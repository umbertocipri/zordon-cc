---
format: 1
id: editor-rewrite
title: The rewrite of the desktop editor, the code phase
description: The editor rebuilt on the design system, cards with covers, a side panel, a dock in a column, links with families.
area: desktop
status: open
created: 2026-11-17
branch: editor-rewrite
done_when: Every batch is done on the branch and the branch goes back to main (K1).
phases:
  A: Foundations
  B: The panel and the card
  C: The images
  D: The frame
  E: The blocks
  F: Tree and neighbours
  G: The links
  H: Focus and filter
  I: Navigator and manual
  J: The canvas
  K: Closing
batches:
  - { code: A1, phase: A, title: "Type, base colours and motion", status: done, date: 2026-11-17, version: 0.10.0-r.1 }
  - { code: A2, phase: A, title: "Signs, tiles and names", status: done, date: 2026-11-17, version: 0.10.0-r.2 }
  - { code: A3, phase: A, title: Texts as data, status: done, date: 2026-11-18, version: 0.10.0-r.3 }
  - { code: A4, phase: A, title: Cost per gesture, status: done, date: 2026-11-18, version: 0.10.0-r.4 }
  - { code: B1, phase: B, title: The right column, status: done, date: 2026-11-18, version: 0.10.0-r.5 }
  - { code: B2, phase: B, title: "Panel: the container", status: done, date: 2026-11-18, version: 0.10.0-r.6 }
  - { code: B3, phase: B, title: The panels of places, status: done, date: 2026-11-22, version: 0.10.0-r.11 }
  - { code: B4, phase: B, title: The panels of people, status: done, date: 2026-11-22, version: 0.10.0-r.12 }
  - { code: B5, phase: B, title: "The panels of teams, files, notes and links", status: done, date: 2026-11-23, version: 0.10.0-r.13 }
  - { code: B5b, phase: B, title: The ↺ of the simple types, status: done, date: 2026-11-24, version: 0.10.0-r.14 }
  - { code: B5c, phase: B, title: A sense check of the edit icons, status: done, date: 2026-11-25, version: 0.10.0-r.15 }
  - { code: B6, phase: B, title: Marked words, status: done, date: 2026-11-25, version: 0.10.0-r.16 }
  - { code: B7, phase: B, title: The action bar and ⋯, status: done, date: 2026-11-30, version: 0.10.0-r.17 }
  - { code: B8, phase: B, title: The group }
  - { code: B9, phase: B, title: The card shell and three steps }
  - { code: B10, phase: B, title: Labels }
  - { code: B11, phase: B, title: Token }
  - { code: B12, phase: B, title: New fields of the model }
  - { code: F1, phase: F, title: The tree outside the panel, status: done, date: 2026-11-19, version: 0.10.0-r.7 }
  - { code: F1b, phase: F, title: A branch in one canvas only, status: done, date: 2026-11-20, version: 0.10.0-r.8 }
  - { code: F1c-1, phase: F, title: A nested canvas stands alone, status: done, date: 2026-11-20, version: 0.10.0-r.9 }
  - { code: F1c-2, phase: F, title: What the old rule leaves written, status: done, date: 2026-11-20, version: 0.10.0-r.10 }
  - { code: F2, phase: F, title: Dimming and neighbours }
---
# Plan: the rewrite of the desktop editor

## Decisions
