import { describe, expect, it } from 'vitest'
import { rmRefusal, statedMinutes, usbVerdict } from '../helpers/update-walk'

// App-update P11a T11.8, the restart's timing leg (G-39, W-6; tests/manual/update-walk.test.ts part 5): three reads the
// walk's part 5 rests on, which run only on the owner's box in a heavy slot, so these rows are their only proof in
// `npm test`.
// - statedMinutes: the restart dialog's "This can take N minutes" from the worst "press to the new window" of every run,
//   by the orchestrator's ruling Q2: ceil(max(1.25 x worst, worst + 30 s) / 60 s). A wrong rounding states a time the
//   restart can outrun (the dialog's help then sends a buyer to the start file while the update still runs, S-13).
// - usbVerdict: Q11's check before every F: root and every F: run, on usb-port-speed.ps1's output: the port's own line must
//   read bcdUSB 0210 and operatingAtSuperSpeed=False, or the walk refuses (a USB 3 link would time the wrong medium).
// - rmRefusal: the Restart Manager guard: no Restart Manager query on a path under updates\applying\ (T11.8 design HF).
// The lines are usb-port-speed.ps1's own format ("port {0}: {1}", its Query's string); the first is the design's probe
// of F: on this box (design.md §0, 2026-12-15).

describe('statedMinutes: the restart dialog\u{2019}s minutes from the worst run (Q2)', () => {
  it.each<[string, number, number]>([
    ['the record\u{2019}s C: run (14.6 s): the 30 s floor decides (44.6 s)', 14_600, 1],
    ['30 s: exactly one minute, no more', 30_000, 1],
    ['30.001 s: the floor crosses the minute', 30_001, 2],
    ['95 s: worst + 30 s (125 s) decides; 1.25 x alone (118.75 s) would say 2', 95_000, 3],
    ['200 s: 1.25 x (250 s) decides; worst + 30 s alone (230 s) would say 4', 200_000, 5],
    ['240 s: 1.25 x is exactly 300 s, so 5 and not 6', 240_000, 5],
    ['241 s: 1.25 x (301.25 s) crosses 5 minutes', 241_000, 6]
  ])('%s', (_, worstMs, minutes) => {
    expect(statedMinutes(worstMs)).toBe(minutes)
  })

  it('refuses a worst case that is no time (no run recorded: Math.max of nothing, or NaN)', () => {
    expect(() => statedMinutes(Math.max())).toThrow(RangeError)
    expect(() => statedMinutes(Number.NaN)).toThrow(RangeError)
  })
})

const USB2 = 'port 7: status 1, VID 0781 PID 5581, bcdUSB 0210, legacy speed 2, operatingAtSuperSpeed=False superSpeedCapable=True'

describe('usbVerdict: F:\u{2019}s port on USB 2, or the walk refuses the F: run (Q11)', () => {
  it.each<[string, string, boolean, string | null]>([
    ['the design probe\u{2019}s line (CRLF): USB 2', `${USB2}\r\n`, true, USB2],
    [
      'a USB 3 link',
      'port 7: status 1, VID 0781 PID 5581, bcdUSB 0320, legacy speed 3, operatingAtSuperSpeed=True superSpeedCapable=True',
      false,
      'port 7: status 1, VID 0781 PID 5581, bcdUSB 0320, legacy speed 3, operatingAtSuperSpeed=True superSpeedCapable=True'
    ],
    [
      'bcdUSB 0210 on a SuperSpeed link',
      'port 7: status 1, VID 0781 PID 5581, bcdUSB 0210, legacy speed 2, operatingAtSuperSpeed=True superSpeedCapable=True',
      false,
      'port 7: status 1, VID 0781 PID 5581, bcdUSB 0210, legacy speed 2, operatingAtSuperSpeed=True superSpeedCapable=True'
    ],
    [
      'a USB 3 device not at SuperSpeed (bcdUSB 0300)',
      'port 7: status 1, VID 0781 PID 5581, bcdUSB 0300, legacy speed 2, operatingAtSuperSpeed=False superSpeedCapable=True',
      false,
      'port 7: status 1, VID 0781 PID 5581, bcdUSB 0300, legacy speed 2, operatingAtSuperSpeed=False superSpeedCapable=True'
    ],
    ['only another port\u{2019}s USB 2 line (port 17)', USB2.replace('port 7:', 'port 17:'), false, null],
    ['the hub not opened', 'port 7: open failed, error 2', false, 'port 7: open failed, error 2'],
    [
      'the SuperSpeed query failed',
      'port 7: status 1, VID 0781 PID 5581, bcdUSB 0210, legacy speed 2, V2 failed, error 1',
      false,
      'port 7: status 1, VID 0781 PID 5581, bcdUSB 0210, legacy speed 2, V2 failed, error 1'
    ],
    ['no output', '', false, null]
  ])('%s', (_, output, usb2, line) => {
    const v = usbVerdict(output, 7)
    expect(v.usb2, v.why).toBe(usb2)
    expect(v.line).toBe(line)
    if (!usb2) expect(v.why, 'a refusal names its reason').not.toBe('')
  })
})

describe('rmRefusal: no Restart Manager query on a path under updates\\applying\\ (T11.8 HF)', () => {
  it.each<[string, string[], number | null]>([
    ['the apply script', ['X:\\updates\\applying\\apply.cmd'], 0],
    ['the folder itself', ['X:\\updates\\applying'], 0],
    ['forward slashes, another case', ['X:/Updates/APPLYING/started'], 0],
    ['a dot segment that leads into it', ['X:\\updates\\staging\\..\\applying\\handoff.txt'], 0],
    ['a trailing dot Windows drops (applying. is applying)', ['X:\\updates\\applying.\\apply.cmd'], 0],
    ['the second of two paths', ['X:\\workspace\\hilbertraum.sqlite', 'C:\\Temp\\hr-walk-0123456789ab\\TM-F\\updates\\applying\\finish-1'], 1],
    ['staging and previous', ['X:\\updates\\staging\\0.1.67-e2e\\files\\HilbertRaum-0.1.67-e2e-portable.exe', 'X:\\updates\\previous\\HilbertRaum-0.1.66-e2e-portable.exe'], null],
    ['names like it that are other folders', ['X:\\updates\\applying-old\\x', 'X:\\applying\\x', 'X:\\updates2\\applying\\x', 'X:\\my updates\\applying\\x'], null],
    ['the root\u{2019}s app and the working copy', ['X:\\HilbertRaum-0.1.67-e2e-portable.exe', 'X:\\workspace\\hilbertraum.sqlite'], null]
  ])('%s', (_, paths, refused) => {
    expect(rmRefusal(paths)).toBe(refused === null ? null : paths[refused])
  })
})
