# Style guide

The mobile app's design system: the patterns every screen and future feature reuses. Read it before building or changing a screen, and update it in the same commit when a pattern changes. Values live in `theme.ts` and `palette.ts`; this guide says which to use and when. Written for module 15 (`visual-design`, approved 2026-10-23, finished 2026-11-10), formerly the local `MOBILE-DESIGN.md`; it replaces "Arcade Night" (2026-09-30).

## App Read

An offline-first game logbook, made of a cover-grid library, search, a per-game editor, and playthrough notes. Cover art carries the colour, and the chrome is soft, rounded and frosted.

- **Direction:** image-led and atmospheric, after two reference screenshots ("Day Transits", "Daily Horoscope").
  - Cover art carries cards and the game screen, always under a dark gradient.
  - Serif headlines are Fraunces; everything else uses the system font.
  - Small uppercase labels sit above big titles.
  - There is one warm gold accent.
- **Themes:** both ship. Dark is the reference: a near-black navy ground, translucent raised surfaces and gold. Light has a warm off-white ground, white cards and a deep gold accent. Image cards keep their dark gradient and white text in both themes, because they are pictures, not surfaces.
- **Theme switch:** in the Account header. It cycles **Auto → Light → Dark**, where Auto follows the phone.
  - The choice is stored in `sync_state.theme` and is never synced.
  - It is applied with `Appearance.setColorScheme`, so alerts, the keyboard and blur follow it.
  - Sign-out or erase resets it to Auto.
- **Posture:** iOS first-class; Android builds but has not been checked. Headers stay native, while the tab bar is custom.
- **Offline:** local-first. Screens read SQLite, and there is no pull-to-refresh until sync gives it something to fetch.

## Tokens: `apps/mobile/src/ui/theme.ts` and `palette.ts`

Screens use tokens only. `literals.test.ts` fails on a hex colour or a font name anywhere else, and on a `BlurView` outside `frosted.tsx`. `theme.test.ts` asserts WCAG AA for every text and background pair in both themes, including text over a white cover through the gradient. Run it whenever a colour changes.

| Group                  | Tokens                                                                                                                                                                                                                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Colour (`palette.ts`)  | `background`, `surface`, `raised`, `frostedFill`, `frostedTint`, `text`, `muted`, `line`, `accent`, `accentFill`, `onAccent`, `selectedFill`, `noteFill`, `noteLabel`, `danger`, `onImage`, `onImageMuted`, `heroFadeFrom`, `panelShadow`, plus `status[EntryStatus]` and `gradients` |
| Space                  | `xs 4 · sm 8 · md 12 · lg 16 · xl 24 · xxl 32`. Screen edges are `lg` and the grid gutter is `sm`                                                                                                                                                                                     |
| Radius                 | `cover 16 · small 16 · card 24 · sheet 28 · pill 999`. Covers use `cover`; image cards, list rows, inputs and small controls `small`; soft cards and notes `card`                                                                                                                     |
| Type, serif (Fraunces) | `display 34` (screen titles, a hero's game name) · `displaySmall 24` (section and sheet titles, image cards) · `displayCaption 16` (Now Playing cards)                                                                                                                                |
| Type, system           | `largeTitle · title · headline · body · callout · subhead · caption · label` (11/700, tracked, for uppercase eyebrows)                                                                                                                                                                |
| Numbers                | `tabularNumbers` (`ui-monospace` / `monospace`, tabular). Use it for every figure: playtime, counts, dates, years                                                                                                                                                                     |
| Motion                 | `press.scale 0.96`, `press.spring`                                                                                                                                                                                                                                                    |
| Misc                   | `minTouchTarget 44`, `displayMaxScale 1.5`                                                                                                                                                                                                                                            |

The rules that go with them:

- **Fraunces is embedded at build time** by the expo-font plugin, so there is no flash of the system font. Refer to it only through `fonts.serif` and `fonts.serifRegular`. Never set `fontWeight` on it: the weight is the file itself, and iOS falls back to the system font when the weight doesn't match.
- **Every serif display `Text` sets `maxFontSizeMultiplier={displayMaxScale}`.** Uncapped, "Library" wrapped mid-word at the largest Dynamic Type size and pushed the header buttons off screen. Body text scales fully.
- **`raised`** sits one step above `surface`: inputs inside a card, or a pressed row. **`selectedFill`** is the gold tint behind the tab bar's active pill; a chosen chip is a solid `accentFill` with `onAccent` text.

## Components: `apps/mobile/src/ui/components/`

- **`Frosted`:** the app's only `BlurView`. It has a near-opaque `frostedTint` over the blur and becomes a solid `frostedFill` when iOS Reduce Transparency is on. It is used for chrome only (the tab bar, round header buttons, sheet heads, toasts and dropdowns), never inside a list or grid cell. Allow one per screen region.
- **`FloatingTabBar` and `useTabBarSpace()`:** a frosted, rounded bar inset from the screen edges, with the active tab as a gold-tinted pill. Content scrolls beneath it.
- **`ImageCard`:** a cover with a gradient, an uppercase label and a serif title, at `radius.small`. It is used for the Now Playing row, captioned only with the time since the game was moved to Playing, newest first; notes and other edits don't change it (no platform; owner, 2026-12-08).
- **`Hero`:** a cover behind the top of a screen, fading into the ground. Two variants: `backdrop`, used by Game detail, is a blurred copy behind a sharp cover at 60% width (`radius.cover`); `full` shows the cover itself at full width, top-aligned.
- **`PillButton` and `RoundButton`:** `RoundButton` is a frosted circle holding an icon, used for header actions (Library's Account, Archive and Debug, and Archive on the game screen). In iOS 26 headers, put it in `unstable_headerRightItems` with `hidesSharedBackground: true` so the system's glass doesn't draw a second background around it. `PillButton` comes `filled` (gold, the one main action), `frosted`, or `plain` (`raised` with a `line` border, `callout` semibold; the pills on Account's Steam card, 2026-12-08).
- **`Sheet`:** a bottom sheet with a frosted head and a serif title.
  - It opens empty, then shows its content after the Modal's `onShow`.
  - For long content, pass `list` (a FlashList) and a skeleton `placeholder` rather than a ScrollView. Before this, See all on Now Playing took a visible pause to lay out about 660 rows.
- **`Dropdown` and `Toast`:** frosted, `radius.sheet`, with a hairline `line` border. A toast shows a tone icon, in `accent` for info and `danger` for an error.
- **`Chip`, `StatusChips` and `FilterBar`:**
  - Chips are pills on `surface` with a `line` border; the selected one is a solid `accentFill` with `onAccent` text.
  - `StatusIcon` gives each status its own icon (heart, layers, game controller, pause, trophy, ban), outlined normally and filled when the status is chosen. It replaced the status dot, and the status colours are unchanged.
  - The filter bar starts with a Favourites chip, then a Steam chip (Steam logo) once Steam is linked (`sync_state.steam_linked`, written by Account and refreshed by Library) or any library entry (not archived) is owned on Steam. Steam lists every game owned on Steam, whatever its status, like Favourites. The status chips and the Now Playing shelf show a Steam game only once it's **sorted** (its status picked on a device; an **unsorted** one still has the import's status clock, ADR-018), so an import never fills Backlog; Favourites shows a favourited one either way (owner, 2026-12-07). If the chip disappears while selected, the library falls back to the default status.
- **`CoverCell`:** a cover with a platform chip at the top left and the open-note count at the top right. A favourite shows a gold `accentFill` banner along the cover's bottom edge with a star in it. There is no status text under the title; VoiceOver still reads the status.
- **`EmptyState`:** an icon, serif copy, and the action that fills the screen.
- **`LoadFailed`:** a failed read with "Try again". It never renders the error, because the error could quote a note (CLAUDE.md, Privacy).
- **`SkeletonBlock`, `CoverGridSkeleton`, `GameRowsSkeleton` and `PlainRowsSkeleton`:** still placeholders in the shape of the final layout. There is no shimmer, because local reads finish in milliseconds. `PlainRowsSkeleton` is text rows with hairline separators (Games to match). Screens that own a shape build it from `SkeletonBlock`: Now Playing's cards and peek, the note form (`NoteFormSkeleton`), the Stats cards (2026-12-09). A screen never shows a spinner or a "Loading…"/"Searching…" message where content will be.
- **`PressableScale`:** every tappable, springing on the UI thread and still respecting Reduce Motion. Full-width rows (`GameRow`) highlight on `raised` instead, inset with `radius.small`.
- **`PrimaryButton`:** the screen's one main action, in the accent fill; disabled while it runs, so a double tap can't repeat it.
- **`HeaderButton` and `HeaderIconButton`:** a text action (Cancel, Done) and an icon action (add, archive, delete) in a native header. `ThemeButton` is a `HeaderIconButton` that cycles the theme. Save's checkmark is `success` green, delete is `danger`. An action that would do nothing is disabled at `disabledOpacity` (40%): a note's Save until something changed, a new note's Add until it has text.
- **`StatusChips`** on the game screen: an unsorted Steam game shows no status selected, and picking any status, its current one included, sorts it, whatever the transition table says (2026-12-07). A game owned on Steam never offers Wishlist (dimmed), and the screen says why: under the game's name, a centred `muted` `subhead` line with the Steam logo, "Owned on Steam".
- **`SearchField`:** the search pill on Search and Match: `surface` with a `line` border, 16 between the pill's ends and its icons (search glyph, iOS clear button), single-line text without a line height so it sits centred (2026-12-07).
- **`StarRating`:** five stars in half steps; tapping the current rating clears it. VoiceOver reads it as one adjustable control.
- **`SortDropdown` and `GenreFilter`** (`library-options.tsx`): the library's sort (choosing the current one again reverses it) and genre filter.
- **`LibraryGrid`:** the paged cover grid shared by Library and Archive.
- **`KeyboardDismiss`:** hides the keyboard on a tap outside the field, never on a drag or scroll.
- **`ConflictMarker`:** a note changed on two devices at once: the notes icon with an exclamation mark on the gold `accentFill` badge. On grid covers it takes the open-note count's place; on Now Playing cards it sits at the top right. A conflicted note's card in the notes list shows an `accent` alert icon at the top right instead.
- **`ConflictDrawer`** (`features/notes/`): a frosted panel floating over the bottom of the note screen, inset `lg` from the sides and above the home indicator, all corners `radius.sheet`, with a `panelShadow` cast upward. A `danger` alert icon and message head it; the other device's version sits below, its box as tall as the text (never under three lines when it has them), and the drawer's top never rises above the middle of the screen: past that, the box scrolls (on the device whose text lost, the stored sides swap, so the form shows this device's own text; unsaved typing is never replaced). A save that creates a conflict stays on the note so the drawer opens at once. If another device resolves it while the drawer is up, the drawer closes and an untouched form shows the resolved text. Keep current and Keep other are plain pills with an icon (`surface` with a `line` border, not frosted: one blur per region); Keep both, the only choice that loses nothing, is the full-width gold button. Each choice ends in a `success` toast named by the button pressed: "Current changes saved.", "Incoming changes saved.", "Notes merged." No swipe or tap closes it, and the form above ignores touches until a choice.
- **Link platforms** (`features/steam/`, 2026-12-07): an Account group below Sync, shown only once the server says whether Steam is linked (loading, offline or Steam off on the server: no group). A soft card per platform: the Ionicons logo and name, then `PillButton`s in the `plain` variant. Unlinked: Connect. Linked: "N games to match" in `muted` when there are any, then Sync and Disconnect side by side; Disconnect confirms with a system alert ("Your games stay in your library."). Toasts: "Steam connected. Importing your library." (`success`), "Importing your Steam library." (Sync), and `problem` toasts when linking fails, the Steam account belongs to another account, or Sync or Disconnect gets no answer ("Steam didn’t answer. Try again."). A Sync that finds Steam unlinked elsewhere just turns the card back to Connect.
- **`ImportBanner`** (`features/steam/`): under the filter bar while the Steam chip is selected, centred. While an import is queued or running: the system `ActivityIndicator` and "Importing n/N" in `muted` `subhead` with `tabularNumbers`; after a failed import, the reason and what to do, in its place; nothing once done. It asks `GET /imports/latest` when it comes on screen or the app returns to the foreground, then every 3 s while an import runs, and stops once none is; an unreachable server is retried every 30 s. Empty Steam chip: "No Steam games yet. They arrive here as the import runs."
- **Games to match** (`app/steam/unmatched.tsx`, 2026-12-07): opened from the "N games to match" line on Account's Steam card (a `muted` line with a chevron). Laid out like Account and Notes (content padded `lg` on every side): the serif title, a `muted` `callout` hint under it, "(Swipe left on a game to hide it.)", then Steam's names as plain rows with a chevron, hairline-separated. Swiping a row left reveals Hide: an `eye-off-outline` icon on `destructiveFill`, never the word; a system alert confirms ("It won’t be listed or imported again.") because the server can't undo it. VoiceOver gets Hide as the row's custom action. Swipes use `react-native-gesture-handler`'s `ReanimatedSwipeable` (the root is a `GestureHandlerRootView`). Empty: "Every Steam game is matched."
- **Match** (`app/steam/match.tsx`): laid out like Games to match: the serif title "Match", then the shared `SearchField` prefilled with the Steam name (no separate name line; owner), and catalog results as `GameRow`s, local and remote merged as on Search. Tapping one matches it, goes back, and toasts "<game> added from Steam." (`success`).
- **`SteamDrawer`:** Connect's bottom drawer, built like `ConflictDrawer` (frosted, floating, `radius.sheet`) inside a transparent modal that slides up; a tap above it closes it, except while the login is open. A serif "Log in with Steam", "Sync your library with Steam" in `muted`, and the gold "Continue to Steam" button (owner, 2026-12-08), which opens Steam's login in an auth session returning to `gameplan://steam`.
- **One icon family:** `@expo/vector-icons/Ionicons`. Never use text glyphs as icons.

## Screens

| Screen             | Look                                                                                                                                                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Library            | A serif title and round frosted header buttons. Now Playing is a horizontal row of image cards, with See all opening a sheet. Then the filter chips and a 3-column cover grid                                             |
| Game detail        | A `backdrop` hero (blurred cover behind a sharp one) fading into the ground, the serif game name, facts and editor controls as pills and soft cards, and Notes as a pill button. Archive is a round frosted header button |
| Search             | A pill search field on a frosted bar, with results as `GameRow`s                                                                                                                                                          |
| Notes, note editor | A serif count. Notes are soft rounded cards, and the form has uppercase labels with rounded fields                                                                                                                        |
| Archive, Account   | A serif title in the content and an empty native header. The signed-in card is a soft card, and the buttons are outlined pills                                                                                            |
| Debug              | Out of scope: it uses whatever tokens it inherits                                                                                                                                                                         |

## States (every data screen)

`useQuery` returns `loading | ready | failed` (with `retry`). Loading shows a skeleton, a failure shows `LoadFailed`, and an empty result shows `EmptyState` with copy written for that screen. The note editor shows its form's shapes while its row loads (2026-12-09; it used to render nothing).

**A screen keeps one layout in every state:** loaded, loading, failed, empty, offline. Same padding, header placement and background. A state never gets its own container (a card or panel the loaded screen doesn't have). A library error state once lost the list's side padding and sat in a white card; that is the failure this rule prevents.

## Always and never

- **Always:** take every colour, font, radius and gradient from `theme.ts`; keep every control's accessibility role and label; give a frosted surface a solid fallback for Reduce Transparency; run the contrast test after a colour changes; check both themes.
- **Never:** put text on cover art without the gradient; use blur inside a list or grid cell; hard-code a colour or font name in a component; add a visible element, container or state UI that wasn't asked for.

## Nav Read

```
platforms: iOS first-class · Android builds, not yet checked · web none
tabs (2): Library · Search      (floating frosted bar; stats-and-portability adds a third)
app/
  _layout            Stack, unstable_settings.initialRouteName '(tabs)'
  (tabs)/index       Library → push game/[id]; header buttons → account, archive, debug
  (tabs)/search      Search  → push game/[id]
  game/[id]          push, transparent header over the hero; Archive in the header
  game/[id]/notes    push → note/new, note/[id]
  note/new           Cancel; confirms discard when text is typed
  note/[id]          Done; edits autosave
  archive            push → game/[id]
  account            push; theme switch in the header; Steam card → steam/unmatched
  steam/unmatched    push; a row → steam/match; swipe left to hide
  steam/match        push; picking a result matches and pops
  debug/*            push (ships until EAS)
sheets: Now Playing "See all" (Sheet + FlashList)
deep links: gameplan:///game/:id, /game/:id/notes, /note/:id, /archive
android back: default pop; note/new confirms discard (usePreventRemove)
max taps to any core screen: 3 (Library → game → Notes → note)
```

## Rules learned here

- **Tab screens pad for the floating bar:** add `useTabBarSpace()` (the bar's height, the gap below it and the bottom inset) to the list's bottom padding. Pushed screens add `insets.bottom`.
- **Never key a list on its filters.** `key={JSON.stringify(filters)}` remounted the grid's header and made the Now Playing row flicker on every chip tap. Keep the list mounted and `scrollToOffset({ offset: 0 })` when the filter changes.
- **Decide on scroll position by thresholds.** A screen that decides something from the scroll position updates state only when a threshold is crossed, never on every frame.
- **Don't trust taps near the right edge in a dev build.** Expo's dev-menu button has an invisible hit area of about 72 pt at the right edge, and it swallows taps there. A control that "doesn't work" only in a dev build may be under it, so check on a Release build.
- **Verify UI on a Metro that watches files.** Metro started with `CI=1` doesn't watch them.
