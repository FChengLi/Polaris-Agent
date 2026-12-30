---
name: Polaris-Agent
description: Local agent workspace in cool white, graphite and star blue.
colors:
  ground: "#f3f5f8"
  surface: "#ffffff"
  raised: "#f6f8fb"
  active: "#e7edf5"
  ink: "#263141"
  muted: "#647185"
  line: "#e2e7ee"
  control: "#c7d0dc"
  accent: "#376fa6"
  accent-soft: "#eaf1fa"
  danger: "#a83e3e"
  success: "#376fa6"
  warning: "#865f22"
  notice: "#fbf4e4"
  negative-soft: "#f9eded"
  code-bg: "#17202d"
  code-ink: "#edf2fa"
  dark-ground: "#171f2c"
  dark-surface: "#1d2634"
  dark-raised: "#232f40"
  dark-active: "#2c3747"
  dark-ink: "#e9edf5"
  dark-muted: "#a6b1c3"
  dark-line: "#344154"
  dark-control: "#5b6c84"
  dark-accent: "#8dbbff"
  dark-accent-soft: "#253f64"
  dark-danger: "#eeaaaa"
  dark-success: "#8dbbff"
  dark-warning: "#e0c386"
  dark-notice: "#363128"
  dark-negative-soft: "#3b2930"
  dark-code-bg: "#11161e"
  dark-code-ink: "#e9edf5"
  accent-hover: "#2b5987"
  dark-accent-hover: "#bed6fa"
  dark-primary-ink: "#14243c"
typography:
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", \"Inter\", \"PingFang SC\", \"Noto Sans SC\", \"Microsoft YaHei UI\", sans-serif"
    fontSize: "clamp(30px, 2.72vw, 46px)"
    fontWeight: 730
    lineHeight: 1.35
    letterSpacing: ".01em"
  page-title:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", \"Inter\", \"PingFang SC\", \"Noto Sans SC\", \"Microsoft YaHei UI\", sans-serif"
    fontSize: "22px"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "-.02em"
  workspace-title:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", \"Inter\", \"PingFang SC\", \"Noto Sans SC\", \"Microsoft YaHei UI\", sans-serif"
    fontSize: "16px"
    fontWeight: 500
    lineHeight: 1.4
  section-title:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", \"Inter\", \"PingFang SC\", \"Noto Sans SC\", \"Microsoft YaHei UI\", sans-serif"
    fontSize: "16px"
    fontWeight: 500
    lineHeight: 1.5
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", \"Inter\", \"PingFang SC\", \"Noto Sans SC\", \"Microsoft YaHei UI\", sans-serif"
    fontSize: "14px"
    lineHeight: 1.5
  conversation:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", \"Inter\", \"PingFang SC\", \"Noto Sans SC\", \"Microsoft YaHei UI\", sans-serif"
    fontSize: "15px"
    lineHeight: 1.8
  control:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", \"Inter\", \"PingFang SC\", \"Noto Sans SC\", \"Microsoft YaHei UI\", sans-serif"
    fontSize: "13px"
    lineHeight: 1.4
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", \"Inter\", \"PingFang SC\", \"Noto Sans SC\", \"Microsoft YaHei UI\", sans-serif"
    fontSize: "12px"
  metadata:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", \"Inter\", \"PingFang SC\", \"Noto Sans SC\", \"Microsoft YaHei UI\", sans-serif"
    fontSize: "11px"
  code:
    fontFamily: "\"IBM Plex Mono\", Consolas, monospace"
    fontSize: "12px"
    lineHeight: 1.65
rounded:
  control: "8px"
  panel: "16px"
  status: "5px"
  user-message: "18px 18px 5px 18px"
  code: "10px"
  inline-code: "4px"
spacing:
  step-4: "4px"
  step-8: "8px"
  step-12: "12px"
  step-16: "16px"
  step-20: "20px"
  step-24: "24px"
  step-28: "28px"
  step-32: "32px"
  step-36: "36px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    padding: "7px 12px"
    typography: "{typography.control}"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
    textColor: "{colors.surface}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "7px 12px"
    typography: "{typography.control}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "7px"
    size: "32px"
  button-danger:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.danger}"
    rounded: "{rounded.control}"
    padding: "7px 12px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "9px 11px"
  navigation:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "40px"
  navigation-active:
    backgroundColor: "{colors.active}"
    textColor: "{colors.ink}"
  status:
    backgroundColor: "{colors.active}"
    textColor: "{colors.muted}"
    rounded: "{rounded.status}"
    padding: "3px 6px"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "20px"
  composer:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "12px"
    width: "min(864px, calc(100% - 2 * var(--gutter)))"
  conversation-row:
    backgroundColor: "{colors.active}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "12px 10px"
---
# Design System: Polaris-Agent

## Overview

The app opens on a deep navy winter scene. One prominent question, the execution and planning controls, and a multiline composer form the starting point. Prompts insert editable text. The first send creates a conversation. Its messages replace the seasonal scene.

Use the blue-and-white North Star for the product mark, favicon and Windows icon. The blue-hatted robot is the assistant mascot. `PolarisMascot.tsx` displays it from the same transparent artwork that places it next to snowmen on the welcome screen. Keep stars and snow outside the transcript.

## Colors

Cool white and cool neutral tones establish the hierarchy; graphite carries text and star blue carries action. Exact values are normative in frontmatter, maintained in `desktop/src/workspace.css` and `desktop/src/chat.css`.

### Primary

- **Star blue** (`accent`): primary buttons, links, carets and focus outlines; the Polaris mark retains its own blue-and-white artwork. `accent-hover` is the primary hover state; `accent-soft` supports semantic status.
- **Success** (`success`): the connected-service dot uses a blue with sufficient contrast in each theme.

### Neutral

- **Cool frame** (`ground`): application chrome and navigation.
- **Cool sheet** (`surface`): main work area, cards, inputs and dialogs.
- **Raised paper** (`raised`): conversation rail, user messages and supporting data surfaces.
- **Neutral selection** (`active`): selected and hovered navigation or conversation rows.
- **Graphite** (`ink`) and **muted graphite** (`muted`): primary reading and supporting labels.
- **Hairline** (`line`) and **control edge** (`control`): large surface dividers and interactive boundaries.
- **Code background/ink** (`code-bg`, `code-ink`): deliberately dark code panels in either scheme.

### Semantic states and automatic dark appearance

`danger` with `negative-soft` marks failure or denial. `warning` with `notice` marks paused, interrupted and attention states. Text labels accompany status color. These are functional signals, not additional brand accents.

Dark is the default. Light and system modes are available in the header. The desktop title bar and approval window follow the selected theme. The frontmatter records the dark theme variables with a `dark-` prefix.

**The Sparse Accent Rule.** Use star blue for primary actions, links and semantic state; keep navigation selection and general working surfaces neutral.

## Typography

**Body and heading font:** Native Apple system faces and PingFang SC when available; bundled Inter and Noto Sans SC provide the Windows fallback. The exact stack is `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "PingFang SC", "Noto Sans SC", "Microsoft YaHei UI", sans-serif`. This creates an Apple-like text rhythm without redistributing Apple fonts.

**Code font:** IBM Plex Mono, followed by Consolas and monospace. Local assets in `desktop/public/fonts/` provide variable Inter and Noto Sans SC (100–900) plus Plex Mono regular (400), with `font-display: swap`. `OFL-Inter.txt`, `OFL-NotoSansSC.txt` and `OFL-Mono.txt` carry their SIL Open Font Licenses. Keep the files and licenses together; Electron loads these bundled assets without network font requests.

The pairing is compact and practical: sans text supports long bilingual reading, while mono distinguishes code and technical data. No display typeface or ratio-based scale is present.

### Hierarchy

- **Headline:** the welcome title scales from 26px on narrow screens to 46px on large displays.
- **Page title:** `page-title`; narrow screens reduce it to 20px.
- **Workspace title / section title:** corresponding frontmatter roles; narrow workspace titles reduce to 15px.
- **Body:** `body` for the application; `conversation` for assistant prose. User prose shares the conversation sizing inside a raised bubble.
- **Control / label / metadata:** corresponding roles distinguish 13px controls, 12px labels and 11px details without uppercase decoration.
- **Code:** `code`; raw run-event data reduces to 11px. Inline code is .88em with a small neutral fill.

**The Reading Rule.** Assistant prose stays directly on the sheet, with the conversation type role and the 824px reading column; user messages alone receive the raised bubble.

## Layout

- Windows reserves a draggable 36px strip for the native caption buttons and snap layouts.
- A single left rail combines new conversation, memory and tasks, deliverables, search, pins and recent conversations. Up to 860px wide, it opens as a drawer.
- The header holds navigation, the command palette and appearance. The status bar shows runs, approvals, service connection and the active model.
- The welcome composer spans up to 930px. Keep the seasonal artwork clear of the prompt buttons. In a conversation, center the 824px reading column above an 864px composer.
- Assistant messages sit directly on the reading surface. User messages have a soft blue background. Keep tool output and progress collapsible.
- Drafts and modes belong to the active window and persist across navigation. Keep pending decisions with their conversation. When readers scroll up, offer a return to the latest message.
- Enter sends after text composition ends. Shift+Enter inserts a line break. Ctrl+K or Command+K opens the command palette.

## Elevation & Depth

The main sheet, shared cards and assistant messages have no shadow. Tonal steps and hairlines define those surfaces. Soft ambient elevation remains on the composer and temporary UI; there is no backdrop blur.

### Shadow Vocabulary

- **Composer** uses `0 12px 30px #0a17251a` on the welcome screen and `0 3px 12px #0a17250a` in chat.
- **Dialog / command palette:** `0 18px 64px #171e2330`.
- **Toast:** `0 6px 24px #26314114`.
- **Connection banner:** `0 4px 12px #2631410d`.
- **Narrow conversation drawer:** `8px 0 24px #26314118`.

The modal and drawer scrim is `#26314142`; it dims rather than blurs the workspace.

**The Sheet Rule.** The main sheet and shared cards remain shadowless. Reserve the documented soft shadows for the composer, overlays and transient feedback.

## Shapes

Broad work surfaces use the panel radius; controls and selected rows use the smaller control radius. Status tags use a compact 5px corner, user messages an 18px corner with a tighter lower right edge, code panels 10px and inline code 4px. Borders are generally 1px; section dividers remain lighter than control edges. The product mark is the selected blue circular badge and white North Star PNG, displayed in its original colors, separate from action icons.

## Components

### Buttons

Compact and steady. Standard buttons use the control radius, 7px × 12px padding and a 34px minimum height. Primary uses blue and cool sheet text; secondary uses sheet, graphite and a control edge. Ghost icons use transparent backgrounds and 32px minimum dimensions. Destructive actions use danger text; explicit destructive confirmation uses a filled danger treatment. Disabled controls retain their shape at .55 opacity.

Hover changes background and border without translation. Standard color transitions are 150ms ease-out. Keyboard focus is a 2px accent outline offset 3px. Primary hover uses the explicit scheme-specific hover color; generic active fill is neutral selection.

### Chips / status tags

Small and descriptive, with 3px × 6px padding, the status radius and 11px text at 1.4 line height. Neutral tags use selection/muted; running and successful states share accent-soft/accent; failure uses negative-soft/danger; paused or interrupted uses notice/warning. Preserve the visible state label.

### Cards / containers

Shared cards, approvals, memory cards, settings sections and observation panels use the panel radius, sheet background, a hairline and 20px padding without shadow. Their titles use the section role; descriptions use 13px with 1.8 line height. Narrow settings and approval panels reduce padding to 16px.

### Inputs / fields

Sheet background, graphite text, a control edge, control radius and 9px × 11px padding. Labels are muted at 12px with an 8px gap. Focus shares the standard outline. Error messages use the negative semantic pairing; selection controls use the accent. The composer textarea relies on the parent focus border rather than its own outline.

### Navigation

Navigation rows are 40px high. Use 1.65 stroke Lucide icons with accessible labels. The current conversation uses the active background. Hover or keyboard focus reveals actions in place of the timestamp. On compact screens the actions stay visible.

### Conversation and composer

The composer grows with input up to a viewport-relative limit. Focus turns the edge blue. The execution and planning buttons communicate their selected state through text, color and `aria-pressed`. The assistant avatar uses the transparent robot artwork. Code and tables scroll within the message.

### Motion

Use 150ms ease-out color transitions. The reduced motion preference disables transitions, animations and smooth scrolling.

## Do's and Don'ts

### Do:

- **Do** preserve the cool white, graphite and star blue roles in both automatic color schemes.
- **Do** use native Apple system fonts where available, bundled Inter/Noto Sans SC elsewhere and keep the shipped font licenses.
- **Do** use Lucide interface icons with a 1.65 stroke and keep the Polaris North Star emblem for product identity.
- **Do** preserve visible keyboard focus, semantic status text and reduced motion behavior.
- **Do** keep long assistant output flat, readable and horizontally safe for code and tables.

### Don't:

- **Don't** add a shadow beneath the main sheet or shared cards.
- **Don't** add hover translation to standard buttons; their states change color and border.
- **Don't** replace the interface icon set with emoji, text glyphs or unrelated icon families.
- **Don't** depend on network font requests or replace the Chinese fallback with a Latin-only stack.
- **Don't** promote a direction catalog value over the value implemented in the stylesheet.

## Brand assets

`desktop/public/brand/polaris-north-star.png` is the selected blue-and-white product emblem. The favicon uses the same PNG. The desktop launcher and native windows use `polaris-north-star.ico`. The 720×313 `winter-mascots.webp` illustration includes the blue-hatted robot in its lower right corner. Keep `PolarisMascot.tsx` and its crop in `chat.css` aligned with the illustration.
