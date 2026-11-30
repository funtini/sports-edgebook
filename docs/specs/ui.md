# UI

The approved design for every screen up to Phase 4 (Hoje, Registo, Importar, Evento, Definições, Múltiplas, Dashboard), on phone and desktop. Design canvas (owner only): [Edgebook design](https://claude.ai/artifact/FSQPYVsrXWufBYNVNXj1tD). This file is the reference; don't depend on opening the canvas.

All user-facing text goes through vue-i18n, PT-PT by default (see [Languages](#languages)). Mobile-first for logging screens, desktop-first for the dashboard. Touch targets ≥ 44px; no horizontal scroll at 390px.

**Layouts**: phone layout below 1024px; from 1024px (`lg`) Hoje, Registo, Evento, Múltiplas and Definições switch to the desktop layouts described under [Screens](#screens), in a centred column of at most 1200px (1100px for Registo and Definições) with 24px side padding. Between 640px and 1023px the phone layout is used with the header links instead of the tab bar.

## Design tokens

CSS variables in `src/assets/main.css`: light on `:root`, dark under `.app-dark` (the class PrimeVue already uses for its dark scheme). Tailwind exposes them as `eb-*` colours (`bg-eb-surface`, `text-eb-muted`, `border-eb-border`, `bg-eb-pos-soft`...). Views use only these, never fixed palette shades (`bg-surface-0`, `text-green-700`), so setting `class="app-dark"` on `<html>` renders every screen in dark with no `dark:` variants.

| Token                         | Light             | Dark              | Use                                               |
| ----------------------------- | ----------------- | ----------------- | ------------------------------------------------- |
| `bg`                          | #f5f6f8           | #0d1015           | page                                              |
| `surface`                     | #ffffff           | #151920           | cards, header, tab bar                            |
| `surface-2`                   | #eef0f3           | #1e232c           | chips, neutral boxes                              |
| `border`                      | #e1e4e9           | #2a313c           |                                                   |
| `text`                        | #12151a           | #e9ecf0           |                                                   |
| `muted`                       | #5a6370           | #9aa4b1           | secondary text, neutral                           |
| `accent` / `on-accent`        | #047857 / #ffffff | #34d399 / #06281c | primary buttons, active nav                       |
| `accent-soft` / `accent-text` | #e3f4ec / #065f46 | #123326 / #6ee7b7 | "Mesmo jogo" chip, active links                   |
| `pos` / `pos-soft`            | #047857 / #e6f4ed | #34d399 / #10261d | profit, Ganho, Favorável                          |
| `neg` / `neg-soft`            | #c0262d / #fcebec | #f87171 / #2a1416 | loss, Perdido, Sem valor                          |
| `info` / `info-soft`          | #1d4fb8 / #e8f0fd | #8fbcff / #16243b | amount staked                                     |
| `purple` / `purple-soft`      | #6d28d9 / #f1ebfd | #c4b5fd / #221a38 | Banger                                            |
| `amber` / `amber-soft`        | #9a5800 / #fbf0dc | #f0b44c / #2b2111 | Valor reduzido, pending banner                    |
| `on-fill`                     | #ffffff           | #0d1015           | text on a filled pos / neg / muted button or pill |

PrimeVue components follow the same tokens through the preset in `src/theme.ts` (Aura with emerald primary; form fields, overlays and text mapped to the `--eb-*` variables).

Type: Inter 400/500/600/700, `tabular-nums` on numbers. Radius: 16px cards, 10–12px buttons and inputs, pills fully rounded. Icons: stroke SVGs in `src/components/AppIcon.vue`.

## Header and navigation

- **Header** (all sizes, 64px, sticky): logo mark + "Edgebook" on the left (links to Hoje); on the right, three 44px buttons: language (flag of the active language), theme (moon in light, sun in dark) and the settings gear (`/definicoes`). Language and theme also show before sign-in; the gear only after. Fits on one line at 390px.
- **Phone (< 640px)**: bottom tab bar with Hoje, Registo, Múltiplas, Dashboard (icon + 11px label, active in `accent-text`). The header holds no nav links.
- **Desktop (≥ 640px)**: the same links in the header; the tab bar is hidden.

Code: `src/App.vue`.

## Prediction row

Shared by Hoje and Evento (`src/components/PredictionRow.vue`). Top to bottom:

1. Mercado - Tipo - Período (12px, muted, followed by a "Live" tag in `neg-soft` / `neg` for live predictions) and the selection with its line (15px semibold; a total's O / U is a 20px badge, O in `accent-soft` / `accent-text`, U in `surface-2` / `text`, read as "Over" / "Under" by screen readers) on the left, together the bet's summary (see [Markets](domain.md#markets)); odd (18px bold) on the right.
2. Two half-width boxes:
   - **Apostado** + amount in the info colours (`info-soft` / `info`), pending rows included. Non-punter rows: "Sem aposta" + "—" on `surface-2` / `muted`.
   - Result: pending "Por resolver" + "—" (`surface-2` / `muted`); won "Lucro" (`pos-soft` / `pos`); lost "Prejuízo" (`neg-soft` / `neg`); void "Nulo" (`surface-2` / `muted`). Non-punter results use the same colours plus a small muted "virtual" tag (1 virtual unit).
3. **Confidence badge** and **value pill**, side by side:
   - Badge (`src/components/ConfidenceBadge.vue`, shared with Definições): 21px circle, 1.5px `text` border, the level number (11px bold) inside. No label on screen; the label is its tooltip and accessible name ("Confiança 4 de 5 · Alta").
   - Pill: fully rounded, 12px bold, text in the band colour on the band's soft fill (`purple-soft`, `pos-soft`, `surface-2` for neutral, `amber-soft`, `neg-soft`). Text is the row label with the index and no brackets: "Banger 1,42", "Favorável 1,20", "Neutro", "Valor reduzido 0,90", "Odd sem valor 0,77" (see [domain.md](domain.md#value-index)). Tooltip: "Índice de valor (probabilidade × odd)".
4. Ganho / Perdido / Nulo: 3 equal columns, 44px; the active one is filled (`pos` / `neg` / `muted`); tapping it again returns the row to pending.

Amounts follow the money display setting (units or euros, see [domain.md](domain.md#units-and-money)).

On Hoje and Evento the rows are `editable`: the bet's summary (item 1, left) is a button (≥ 44px tall, `surface-2` on hover, a small pencil icon after the market line, accessible name ending "Editar prognóstico") that opens [Editar prognóstico](#edit-a-prediction).

With `layout="line"` the row keeps this stacked layout below 1024px; from `lg` its own width (container query) picks the grid:

- **≥ 880px** (Hoje): the one-line grid of Hoje desktop (columns `1fr · 76px · 176px · 120px · 120px · 204px`, the outcome buttons 3 × ≥ 64px wide, 44px tall).
- **680–879px** (Evento's right column): the same line with the confidence badge and value pill under the selection (columns `1fr · 64px · 104px · 112px · 204px`).
- **< 680px**: the stacked layout.

### Edit a prediction

`src/components/PredictionEditDialog.vue`, opened from an editable prediction row. Rules: [domain.md](domain.md#editing-a-prediction).

- **Phone**: a bottom sheet over a scrim (max 92% of the height, rounded top, the form scrolls). **From 640px**: a centred modal, max 560px wide.
- **Header**: "Editar prognóstico", the game ("Casa – Fora", muted) and the bet's summary (Mercado - Tipo - Período - Seleção), read-only; a 44px close button.
- **Form**, the logging form's pieces in its order: Pré-jogo / Live switch, a dashed "Alterar escolha (mercado, seleção, linha)" button, Odd, Confiança (the five buttons, probability · odd justa beside the title), the Índice de valor card, the punter card (Valor apostado, Casa de apostas) and Notas (open when the row has notes).
- **Footer** (sticky): "Cancelar" and "Guardar alterações"; errors inline per field, a save failure as a message above the buttons. Saving closes it, shows a "Prognóstico atualizado" toast and puts the saved row in the list. Escape, the scrim and the close button cancel, except while saving.
- **Alterar escolha** opens a "Escolha" card in place of the button with Registo's Mercado, Tipo, Período, Seleção and Linha (`PickFields.vue`, stacked), filled with the pick as logged; "Manter original" closes it and keeps the logged pick. The header summary keeps showing the logged pick until the save.
- On Hoje the `N` shortcut is off while it is open.

### Edit an event

`src/components/EventEditDialog.vue`, opened by the pencil button at the top right of the Evento game card. Rules: [domain.md](domain.md#editing-an-event).

- Same frame as [Edit a prediction](#edit-a-prediction): bottom sheet on phone, centred modal (max 560px) from 640px, Escape / scrim / close button cancel except while saving.
- **Header**: "Editar evento" and the game as stored ("Casa – Fora").
- **Form**: a one-line hint, then the "Novo evento" fields of Registo (`GameFields.vue`): Data, Hora, Liga (opcional), Equipa da casa, Equipa de fora, with league and team suggestions.
- **Footer**: "Cancelar" and "Guardar alterações". Saving closes it, shows an "Evento atualizado" toast and updates the game card.
- **Same game found**: the footer turns into an amber "Este jogo já existe" card (the existing game, date · time, league, score if any, and what merging does) with "Voltar" and "Juntar eventos". Changing any field drops the card. Merging shows "Eventos juntos" and opens the kept event.

## Screens

### Hoje

- **Phone**: day switcher (‹ [calendar] Hoje · ter, 27 out ›, the middle opens a date picker), summary card (with the "Múltiplas do dia" line at its foot), amber "pendentes de dias anteriores" banner, games grouped under a header (time chip, "Casa – Fora", league, chevron to the event) above a card of rows.
- **Desktop**, one column, top to bottom:
  1. Day switcher centred (date button at least 260px wide).
  2. **Resumo do dia** strip (one card): "Lucro punter" big on the left (34px, `pos` / `neg`) with "N de M liquidados" under it, a vertical rule, then five tiles on `surface-2`: **Apostado** (value in `info`), **Prognósticos**, **Ganhos** (`pos` when above 0), **Taxa de acerto**, **Em aberto** (`amber` when above 0). Tile backgrounds stay neutral; only the numbers carry colour. Under "N de M liquidados", the "Múltiplas do dia" line.
  3. The amber pending banner, full width.
  4. "Prognósticos" title with the **Novo prognóstico** button on its right (primary, with a `N` key hint; pressing N anywhere on Hoje opens `/registo` unless focus is in a field).
  5. Games: header line as on phone (with "Ver jogo ›"), then a card whose rows are one grid line each: Prognóstico (market + selection) · Odd (76px column, right-aligned, 18px gap before the next column) · confidence badge + value pill · Apostado box · Resultado box · Ganho / Perdido / Nulo. No column header row.

### Evento

- **Phone**: "‹ Hoje", game card (league, date · time, a pencil button that opens [Editar evento](#edit-an-event), teams with the score in the middle, Resultado inputs + "Guardar resultado"), "Prognósticos" list, dashed "+ Novo prognóstico", "Análise do jogo · Em breve" placeholder.
- **Desktop**: "‹ Hoje", then two columns: left (340px) the game card and the analysis placeholder under it; right the "Prognósticos" title with count, the dashed "+ Novo prognóstico" button on its right (the full-width one under the list is phone only), and the rows with `layout="line"` (one line from a 680px column, about 1080px of window; see [Prediction row](#prediction-row)).

### Registo

- **Phone**: the logging form restyled with the tokens; value-index card in the band's colours; stake in the info colour. Until an event is picked or being created only the "Evento" label (with "+ Novo evento" on its right), the search and, under it, **Recentes** show: one card with a 64px row per event (teams; day · time · league; the prediction count in a pill, `accent-soft` when the game is today; chevron). On desktop Recentes is three tiles side by side (league in caps and "N prognósticos" pill on top, teams 16px bold, day · time). Recentes hides while something is typed. Linha is `[Over | Under] [−] [field] [+]` for totals and `[−] [field] [+] [±]` for handicaps, 48px buttons, the number centred. Every enabled button shows the pointer cursor on hover (base rule in `main.css`; Tailwind 4 resets it).
- **Desktop**: title "Novo prognóstico" (26px). Until an event is picked, one full-width card with the event search and the Recentes tiles. Then two columns: left card with the event (or "Mesmo evento" chip), the Pré-jogo / Live switch (max 320px), the Mercado and Tipo chips, Período and Seleção side by side, Linha (totals and handicaps only) and Odd side by side, Confiança (five buttons) and "Adicionar notas"; right column (380px) with the value-index card, the punter card and "Guardar prognóstico" with the hint "Enter para guardar · o jogo fica selecionado" (desktop only). Tab order follows the columns: left card, then the right column.

- **Importar** (Phase 4, [slip-import.md](slip-import.md)): in the search state, a dashed tile "Importar de uma imagem" under Recentes on phone, and an "Importar aposta" button next to the title on desktop. Both open `/registo/importar`. Múltiplas has the same "Importar aposta" button next to its title (phone and desktop), and the import goes back there.

### Importar

Route `/registo/importar`. Behaviour, matching and saving rules: [slip-import.md](slip-import.md).

- **Enviar**: "‹ Registo", title "Importar aposta", a dashed drop zone ("Escolhe uma ou mais imagens de boletins · PNG, JPEG ou WebP"), one "Escolher imagens" button (multi-select; on a phone the system picker offers the camera and the gallery), and the note "A imagem não é guardada."
- **Fila** (several images, [slip-import.md](slip-import.md#several-images)): a summary card with the count, the per-state line, "Registar N sem avisos" (primary) and "Rever um a um"; then one row per image (56px thumbnail, title, details, warnings in `amber`, a state pill: `pos-soft` for Sem avisos and Registado, `amber-soft` for Com avisos, `neg-soft` for Erro), each with 44px "Tentar outra vez" and "Tirar da fila" buttons; then a dashed "Adicionar imagens" button. "Registar sem avisos" is a sheet on phone and a modal on desktop, with "Confiança para todos" on top and one card per slip.
- **A ler**: the image as a thumbnail and a progress line ("A ler o boletim…").
- **Confirmar aposta**:
  - Desktop: a modal over a scrim. The image is on the left (about 420px, scrolls on its own); the right column holds the Boletim card, then one card per prediction.
  - Phone: a full-screen sheet with "Ver imagem" at the top.
  - Prediction cards: the event question uses `amber-soft` with an `amber` border; "Campos a confirmar" is an amber block; the linked-event and duplicate notes use `accent-soft`; the new-event note uses `surface-2`.
  - Footer: sticky on both layouts. It holds the missing-items line, "Cancelar" and the save button (disabled until everything is answered).
  - Touch targets are 44px or more.

### Múltiplas

Two tabs: **Criar** and **Guardadas** (segmented, next to the "Múltiplas" title). An "Importar aposta" button (44px, image icon) sits beside the title and opens the [slip import](slip-import.md) with `?origem=multiplas`. Behaviour of the generator itself: [multiples-generator.md](multiples-generator.md). `?vista=guardadas` opens Guardadas (the tab switch keeps the URL in step).

- **The multiple (slip)** starts empty: "Múltipla vazia · Adiciona prognósticos à mão, gera-os, ou as duas coisas." Header: title ("Múltipla · 5 prognósticos") and a summary line ("2 manuais · 3 gerados · 2 fixados · Melhor valor"); **Gerar outra (n)** on the right while there are unpinned legs.
- **Leg row**: time · game (and league on desktop), an origin chip (**Manual** in `info` colours, **Gerado** on `surface-2`), market + selection, odd, confidence badge + value pill, and three 44px icon buttons: **fixar** (padlock, `aria-pressed`; pinned = `accent-soft` fill, `accent` border, closed padlock), **trocar** and **remover**. A pinned row has a 3px `accent` left border. Legs added by the generator or by "Gerar outra" get an `accent-soft` background until the next change, so the eye lands on them. **Trocar** replaces the leg in place with the generator's pick from another game, under the Gerador's current mode and filters (`swapLeg`); pressing it again on the same row never repeats what that row has shown: it goes through the mode's picks, then the window's other predictions at random, and only starts over once all have been shown. The new leg is **Gerado** and unpinned. When nothing fits, an `amber-soft` line under the legs says so ("Não há outro jogo para trocar este prognóstico.", or "Não há prognósticos suficientes com estes filtros." for the generator and Gerar outra).
- **Totals** (once there is a leg): Odd total, Probabilidade, Valor esperado (signed colour); "Fora da tolerância" amber note for Odd alvo; Valor apostado stepper (info colour; units step 0,5, or euros step 5 when `money_display` is euros, stored in units), "Lucro se ganhar", "Limpar tudo", and **Guardar simulada** / **Apostar**, disabled with "Junta pelo menos 2 prognósticos para guardar." below 2 legs. Phone: the two save buttons side by side, "Limpar tudo" under them.
- **Saving** (`src/stores/multiples.ts`): `origin` is `manual` (every leg manual), `generated` (every leg generated) or `mixed`; `generator_mode` / `generator_params` come from the last generation, swap included, and are kept only when a leg is generated (params: the filters, `legs`, `targetOdd` / `tolerance`, the random `seed`, `pool`, and the window's `{ from, to }`); `total_odd` to 3 decimals; each `multiple_legs` row has `odd_at_selection` and its origin. Guardar simulada saves `is_placed = false` with no stake; Apostar saves the stake. Then a "Múltipla guardada" toast and the slip is emptied (the Gerador keeps its settings). If the legs fail to save, the multiple row is deleted again.
- **State**: the slip, the stake and the Gerador's settings live in a Pinia store (`useMultipleDraft`, `src/composables/useMultipleDraft.ts`), so leaving the screen and coming back keeps them for the session (not across reloads).
- **Adding by hand**: the predictions list of the generator's window (search field "Procurar jogo ou mercado"; rows with time · game, market · selection, value dot + label, odd and a 44px "+"). A prediction already in the multiple shows "Na múltipla"; another prediction of a game already used shows "Jogo já na múltipla"; both are dimmed. Hand-added legs come in pinned.
- **Gerador**: Jogos (2×2: Hoje, Amanhã, 3 dias, **Personalizado**, each with its prediction count; Personalizado shows "De" / "Até" date inputs, today to today + 13, at most 14 days, and "N prognósticos em D dias"), Modo (six cards in 2 columns), "Prognósticos a gerar" stepper (1–6; 2–6 while the slip is empty, as the generator needs 2 legs to start a multiple) or, for Odd alvo, the target stepper and tolerance chips (±5 / 10 / 20%), Filtros (collapsed, "Filtros (n)" with n active: Confiança mínima Qualquer / 1+ … 5+, Odd mínima / máxima, Mercados and Ligas of the window as toggle chips, "Só prognósticos sem aposta", "Limpar filtros"), and the button "+ Acrescentar N prognósticos" (Odd alvo: "Completar até odd X"). Text: "Acrescenta prognósticos aos que já tens. "Gerar outra" usa estes jogos e este modo."
- **Phone layout**: the slip card holds two half-width buttons at its top, **Adicionar** and **Gerador**; each opens its panel inside the card under them (one at a time, the open one filled `accent`). The predictions list scrolls inside the panel (max 328px). Generating closes the Gerador panel.
- **Desktop layout**: two columns. Left (max 400px): the **Gerador** card, then the **Lista de prognósticos** card ("Prognósticos · hoje · entram já fixados", search, list scrolling at 394px ≈ 6 rows). Right: the slip. The Gerador card is collapsible and **starts minimized**: a header with the spark icon, "Gerador", a one-line summary ("Melhor valor · hoje · 3 prognósticos") and a 44px chevron button (`aria-expanded`); generating minimizes it again.
  Code: `src/views/MultiplesView.vue`, `src/components/MultipleGenerator.vue`, `MultiplePredictionList.vue`, `MultipleLegRow.vue`, `src/composables/useMultipleDraft.ts`, `src/stores/multiples.ts`, `src/domain/multipleDraft.ts`.

- **Guardadas** (loaded each time the tab opens): newest first, filter chips Todas / Apostadas / Simuladas. Each card: date · "N prognósticos", a chip with the origin and mode ("Manual" in `info` colours; "Odd alvo"; "Mista · Mais confiança"), a void note with the effective odd ("1 nula · odd 2,26"), total odd, the Apostado box (`info`, or "Simulada" + "—") and the result box as in the prediction row (Lucro / Prejuízo / Nulo / Por resolver, "virtual" for simulated, on 1 unit), and the legs (by kickoff) with a status dot (✓ / ✕ / – / •), game, market · selection and the odd at selection (void legs' odd muted and struck through). Status and profit always come from the legs (see [domain.md](domain.md#settlement)). Phone: legs behind "Ver prognósticos"; desktop: a card grid (`auto-fill minmax(340px, 1fr)`) with legs always visible. Each card has **Reutilizar** (copy icon + text, 44px): opens Criar with those legs, all pinned, keeping each leg's origin (and the saved generation, and the stake of a placed one), replacing the current draft, and an `info-soft` note "Cópia da múltipla de <data>. Vem toda fixada: desfixa o que queres gerar de novo." with a close button. Legs whose game has already started are left out and the note adds "N prognósticos ficaram de fora porque o jogo já começou." Simulated cards also have **Apagar**, confirmed inline ("Apagar esta múltipla simulada?" Cancelar / Apagar); placed multiples cannot be deleted.
  Code: `src/components/SavedMultipleCard.vue`, `src/domain/savedMultiples.ts`, `src/stores/multiples.ts` (`list`, `removeSimulated`).

### Definições

- **Phone**: one column of cards: the settings form (Mostrar valores em, Valor da unidade, Banca inicial, Leitura de boletins, save), Aparência, Níveis de confiança, Conta.
- **Desktop**: two columns: the form on the left; Aparência, Níveis de confiança and Conta on the right (max 420px).
- **Mostrar valores em**: segmented Unidades | Euros, with "Tudo é registado em unidades. Em euros, cada valor é unidades × valor da unidade. O Dashboard tem o seu próprio botão para trocar."
- **Valor da unidade**: preset buttons 10 / 20 / 30 / 100 €, "Outro valor" field, "Exemplo: 1,8 unidades = 36 €".
- **Banca inicial**: in units, with its value in euros under it.
- **Leitura de boletins**: three full-width option buttons (`aria-pressed`, 56px), each with its name and a muted hint: Económico ("Haiku · cerca de 0,1 cêntimo por boletim", default), Equilibrado ("Sonnet · cerca de 2 cêntimos por boletim"), Máximo ("Opus · 5 a 10 cêntimos por boletim"). The chosen one has an `accent` border on `accent-soft`. Once an option has reads with logged tokens, a third muted line shows their real cost: "Real: 1,6 cêntimos (USD) por boletim, média das últimas 3 leituras" ("média da última leitura" with one), averaging the last 3 reads with that option's model; without any, the estimate alone. Under them: "Modelo que lê as imagens em Importar aposta. Cada leitura é paga à API do Claude; tu confirmas tudo antes de gravar." Saved with the rest of the form; behaviour in [slip-import.md](slip-import.md#reading-read-slip-edge-function).
- **Save**: one full-width primary button, "Sem alterações" and dimmed until something changes, then "Guardar alterações"; after saving, a `pos-soft` "Definições guardadas." line.
- **Aparência**: Idioma (Português | English) and Tema (Claro | Escuro), segmented, applied at once and kept per device like the header toggles ("Também os trocas no cabeçalho, em qualquer ecrã.").
- **Níveis de confiança**: read-only table with the confidence badge + label, probability and fair odd; "A edição chega com a calibração (Fase 5)."
- **Conta**: email and "Terminar sessão" (outlined).
- **Equipas e ligas**: a link card in the right column (under Aparência), "Junta nomes repetidos da mesma equipa ou liga e gere os nomes alternativos.", with a chevron; opens [Equipas e ligas](#equipas-e-ligas).
- The header gear is shown active (`accent-soft` / `accent-text`) on this screen; no tab is active on phone.

### Equipas e ligas

`/definicoes/dados`; behaviour in [domain.md](domain.md#teams-and-leagues). The header gear stays active.

- **Top**: "‹ Definições", the title, a one-line intro, and a segmented **Equipas · N | Ligas · N**.
- **Possíveis duplicados**: a card, `amber-soft` with an `amber` border while it has suggestions (plain surface and "Não há equipas com nomes parecidos." otherwise). Each suggestion asks "Qual fica?" with the two names as option buttons (name, league for teams, events, aliases; the chosen one has an `accent` border on `accent-soft` and "✓ Fica"), then "Não são a mesma" (text) and "Juntar" (primary).
- **List**: a search over names and aliases, then one 56px row per team or league (name; league · events · aliases), sorted by name. A tap opens its panel (`surface-2`): "Nomes alternativos" with a hint, the aliases as chips with a 44px remove button, a field + "Adicionar", and "Juntar com…".
- **Juntar dialog** (a sheet on phone, a modal from 640px): from "Juntar com…" it first asks "Com qual?" (a search, look-alikes first); then "Qual nome fica?" with the two as option buttons (the one with more events preselected), an amber block saying what happens ("«X» deixa de existir: os seus 12 eventos passam para «Y», e «X» fica como nome alternativo.", for teams "Se o mesmo jogo ficar registado duas vezes, os dois são juntos.", and "Não dá para desfazer."), and "Cancelar" / "Juntar". After merging, a toast and the kept row opens.
- **Phone**: one column: duplicates, then the list. **Desktop**: the list on the left, duplicates on the right (420px, sticky).

### Dashboard

Desktop-first; usable at 390px with no page-level horizontal scroll. Metrics and definitions: [metrics.md](metrics.md). No metric maths in the view: every number comes from `src/domain/metrics.ts`.

- **Top bar**: "Dashboard" and a subtitle with the period's dates and the number of settled bets ("29/09/2026 – 28/10/2026 · 32 apostas liquidadas"; Tudo: "Desde <data>"). Three segmented controls, on the right on desktop and stacked full width on phone: period **7 dias / 30 dias / Ano / Tudo** (default 30 dias), scope **Punter / Todos / Múltiplas** (default Punter), **Unidades / €** (starts from `money_display`, not saved).
- **KPI cards** (grid `auto-fit minmax(220px, 1fr)`, 2 columns on phone): **Lucro** (+ "29,50 unidades apostadas"), **Yield** ("Lucro ÷ apostado"), **Taxa de acerto** ("18 de 30 · nulos excluídos"), **Edge** in percentage points ("+10,8 pp", "break-even 49,2%"). Percentages with one decimal; signed values in `pos` / `neg`; a metric with nothing to measure shows "—".
- **Lucro acumulado**: ECharts line chart (`src/components/ProfitChart.vue`), one point per day of the period. The singles line follows the scope (Punter, or Todos) in `accent`; Múltiplas in `info`; dashed zero line; y axis and tooltip in units or € per the toggle. Colours are read from the `--eb-*` tokens and read again when the theme switches.
- **Punter vs múltiplas**: beside the chart on desktop, under it on phone (two columns). For each: count, P/L, yield, hit rate, and "Menos de 30 apostas: lê com cautela." when n < 30.
- **Desempenho por segmento**: tabs Mercado e tipo, Mercado, Período, Pré-jogo / Live, Liga, Equipa, Faixa de odd, Confiança, Índice de valor, Casa de apostas, Dia da semana (the tab row scrolls on phone). Table: Segmento, Apostas, Acerto, Odd média, Yield (diverging bar, `neg` left and `pos` right of the centre, ±20% fills its side, plus the number), Lucro. Rows with n < 30 are `muted` with an "amostra pequena" tag. Segment labels: catalogue markets and types (Mercado e tipo reads "Resultado - 1X2" for FT and puts the period after the market otherwise: "Resultado HT - 1X2", "Cartões 2P - Total") and confidence and value-band labels in the active language, odds bands as "1,80–2,19" / "5,00+", weekdays by name; everything else as stored. The table scrolls horizontally inside its card on phones. **Sorting**: by number of bets, largest first, by default. Each column header is a button (44px, `aria-sort` on the active one) with an arrow beside the active column (`accent-text`; faint on hover/focus for the others): picking a column sorts it largest first (Segmento A to Z), picking it again flips it. Rows without a value (no hit rate or yield) go last either way; ties go to more bets, then the label. On phone, where the columns don't fit, a "Ordenar por" select (same columns) and a 44px ascending/descending arrow button sit above the table. **Mínimo de apostas**: segmented Todas / 5+ / 10+ / 30+ (default Todas), right-aligned on desktop, full width under its label on phone; hidden segments are counted under the table ("4 segmentos com menos de 10 apostas escondidos."). Sort and minimum stay while switching tabs and are not saved (`sortSegments`, `withMinBets` in `src/domain/metrics.ts`). With scope Múltiplas the table is replaced by "Os segmentos contam só prognósticos simples: escolhe Punter ou Todos."
- **Empty state**: "Sem apostas liquidadas neste período." when the period has no settled bet in any scope. When only the chosen scope is empty, the dashboard stays (0 bets, metrics "—") so the other scopes and Punter vs múltiplas are one tap away.
- Calibration, CLV, drawdown and the calendar come in Phase 5.

Code: `src/views/DashboardView.vue`, `src/stores/bets.ts`, `src/domain/bets.ts`, `src/domain/periods.ts`.

### Login, 404

Cards on `surface` with the same type scale.

## Languages

- **PT-PT** is the default and the source of truth; **EN** is the second language. The first visit starts in EN when `navigator.language` starts with `en`, otherwise PT-PT. The header toggle switches live (no reload); the choice is kept per device in `localStorage` (`edgebook.locale`) and set on `<html lang>`.
- **Strings**: every UI string is a key in `src/locales/pt-PT.ts`; `src/locales/en.ts` is typed from it and a test checks both have the same keys. Group keys by screen or component (`today.*`, `event.*`, `logging.*`, `settings.*`, `predictionRow.*`...), shared ones under `common.*`. Components use `useLocale()` (`src/composables/useLocale.ts`) for `t`, the `Intl` locale and the helpers below.
- **Errors**: Zod issue messages in `src/domain/schemas.ts`, `UserError` messages and `userMessage` fallbacks are keys (`validation.*`, `errors.*`, `<screen>.loadFailed`...). Views keep the key and show it with `message()`, which translates keys and shows any other text (e.g. a Supabase auth error) as is.
- **Numbers and dates** follow the language: `src/domain` formatters take the locale as a parameter (default `pt-PT`); EN uses `en-GB` for `Intl` (27/10/2026, `+€36.20`). PrimeVue day/month names and button labels follow too (`src/i18n/primevue.ts`).
- **User data is never translated**: league and team names, selections typed for type Outro, bookmakers and notes show as stored. Confidence labels (`confidence.1`–`5`) and the market catalogue (`catalogue.*`: markets, types and sides, stored as codes) show in the active language.

## Theme

- Light and dark. Default follows `prefers-color-scheme`, live (an OS switch applies without a reload); the header toggle's choice is kept per device in `localStorage` (`edgebook.theme`) and wins from then on.
- The theme button uses the `moon` / `sun` stroke icons in `AppIcon.vue` rather than `pi pi-moon` / `pi pi-sun`: primeicons is not installed and every other icon is an inline SVG there.
- The class `app-dark` on `<html>` switches the `--eb-*` tokens, PrimeVue's dark scheme and Tailwind's `dark:` variant (`@custom-variant dark` in `main.css`; views shouldn't need it).
- An inline script in `index.html` applies the theme before the app loads, so there is no flash of the wrong one; `src/lib/preferences.ts` mirrors it and a test runs the script to keep them in sync.
- `<meta name="theme-color">` follows the theme with the header surface: `#ffffff` light, `#151920` dark.
- Contrast: every text/background token pair the screens use (body, muted, badges and boxes on soft fills, pills and buttons on solid fills, P/L) is at least 4.5:1 (WCAG AA) in both themes; `src/__tests__/contrast.spec.ts` checks it from `main.css`.
