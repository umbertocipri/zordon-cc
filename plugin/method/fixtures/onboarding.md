---
format: 1
id: onboarding
title: The onboarding of the mobile app
description: The first five minutes in the app, from the welcome screen to the first saved note, on phones and tablets.
area: prototypes
status: open
created: 2026-11-16
done_when: The flow ships at 9:16, 16:9 and 16:10 at final quality and the product owner approves it.
phases:
  T18: The notes of 2026-11-30 on the T17e build
  D: The phone layout and the 16:10
batches:
  - { code: L1, title: The skeleton, status: done, date: 2026-11-17 }
  - { code: L2, title: The copy, status: done, date: 2026-11-17 }
  - { code: L3a, title: The cards and their states, status: done, date: 2026-11-17 }
  - { code: L3b, title: "Sign-up, Continue, links and D", status: done, date: 2026-11-17 }
  - { code: L4, title: "The layout, the motion and the words", status: done, date: 2026-11-17 }
  - { code: L4b, title: The dark mode, status: done, date: 2026-11-17 }
  - { code: L5a, title: "The flow, steps 0-7", status: dropped, reason: replaced by the new flow (4b) }
  - { code: L5b, title: "The flow, steps 8-11", status: dropped, reason: replaced by the new flow (4b) }
  - { code: L5c, title: "The flow, steps 12-15", status: dropped, reason: replaced by the T batches }
  - { code: T1, title: The still frames of the new flow, status: done, date: 2026-11-17 }
  - { code: T2, title: "The motion test, with T2c-T2g", status: done, date: 2026-11-17 }
  - { code: T3, title: The whole flow in draft, status: done, date: 2026-11-18 }
  - { code: T4, title: The fixes on the whole flow, status: done }
  - { code: T5, title: The sixteen notes on the T4 build, status: done }
  - { code: T6, title: The eleven notes on the T5 build, status: done }
  - { code: T7, title: The night notes on the T6 builds, status: done, date: 2026-11-20 }
  - { code: T8, title: The notes on the T7 build, status: done }
  - { code: T9, title: The notes on the T8 builds, status: done, date: 2026-11-20 }
  - { code: T10, title: The notes on the T9 build, status: done, date: 2026-11-22 }
  - { code: T11, title: The notes on the T10 build, status: done, date: 2026-11-23 }
  - { code: T12, title: The notes on the T11 build, status: done, date: 2026-11-24 }
  - { code: T13, title: "Flicker, contrast and spacing", status: done, date: 2026-11-24 }
  - { code: T14, title: The notes on the T13 build, status: done, date: 2026-11-25 }
  - { code: T15, title: The captions and the small screens, status: done, date: 2026-11-25 }
  - { code: T16, title: The seven notes on the T15c build, status: done, date: 2026-11-29 }
  - { code: T17, title: The four notes on the T16h build, status: done, date: 2026-11-30 }
  - { code: T18a, phase: T18, title: "The tail of the sound, with T18a-bis", status: done, date: 2026-11-30 }
  - { code: T18b, phase: T18, title: The light, status: done, date: 2026-11-30 }
  - { code: T18c, phase: T18, title: The swipes with the fade, status: done, date: 2026-11-30 }
  - { code: T18d, phase: T18, title: The Sign-up button, status: done, date: 2026-11-30 }
  - { code: T18e, phase: T18, title: The empty state that fills up, status: done, date: 2026-11-30 }
  - { code: T18f-1, phase: T18, title: A slower welcome and the ending, status: done, date: 2026-12-01 }
  - { code: T18f-2, phase: T18, title: The highlight per letter, status: done, date: 2026-12-01 }
  - { code: T18g, phase: T18, title: The whole build, status: done, date: 2026-12-01, waiting_for: "your look at the build in builds/onboarding/t18/draft.mp4" }
  - { code: D1, phase: D, title: The first screen at 9:16, status: done }
  - { code: D2, phase: D, title: The screens of the whole flow, status: done }
  - { code: D2-bis, phase: D, title: The touch-up of D2 on the T17e build, status: done, date: 2026-11-30 }
  - { code: D3, phase: D, title: The captions at 9:16, after: [T18g] }
  - { code: D4, phase: D, title: "The colours, the icons and the tablet", after: [D3] }
  - { code: D5a, phase: D, title: "The grid at 9:16, the layout", after: [D4] }
  - { code: D5b, phase: D, title: "The grid at 9:16, the motion", after: [D5a] }
  - { code: D6, phase: D, title: The whole flow at 9:16, after: [D5b] }
  - { code: L6, title: The final build and the releases, after: [D6] }
---
# Plan: the onboarding of the mobile app

## Next step

```text
Resume the onboarding of the mobile app (plans/onboarding.md), batch D3: the captions at 9:16 on the build of T18g.
First: if T18g still has waiting_for, ask the product owner for a verdict on the build and stop.
Read: the header, section 4b, the "#### D3" section. Do not read the whole plan (1.1 MB).
Where: main, last commit 41573705, expected suite 219/219.
Don't touch: screens/welcome.js outside WINDOW_D, version.ts.
(zordon-cc, step onboarding/D3)
```

## Decisions

The body of the plan stays as it is.
