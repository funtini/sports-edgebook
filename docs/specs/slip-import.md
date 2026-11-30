# Slip import (image)

Phase 4. The owner uploads a screenshot or photo of a bet slip from a bookmaker (a single or a multiple), the app reads it, and a confirmation window shows every prediction and field so the owner can fix whatever was misread before anything is saved. Design canvas (owner only): [Edgebook design](https://claude.ai/artifact/FSQPYVsrXWufBYNVNXj1tD), row "Importar aposta por imagem".

## Flow

1. **Entry**, on Registo (`/registo`), in the search state (before an event is picked):
   - Phone: a dashed tile "Importar de uma imagem" under Recentes.
   - Desktop: an "Importar aposta" button next to the "Novo prognóstico" title.
   - Both open `/registo/importar`.
   - Also on Múltiplas: an "Importar aposta" button next to the title, on phone and desktop. It opens `/registo/importar?origem=multiplas`, and the import goes back to Múltiplas: "‹ Múltiplas", and after saving (Guardadas when a multiple was saved).
2. **Enviar**: one or more images (PNG, JPEG or WebP), from a single "Escolher imagens" button (on a phone the system picker offers the camera and the gallery) or dropped on the zone. One image follows the steps below; several go through the [queue](#several-images). Each image is shrunk in the browser to at most 1600px on its long side and re-encoded as JPEG before upload.
3. **A ler**: the image goes to the `read-slip` Edge Function (below). The screen shows the image and a progress state; on failure it says so and offers "Tentar outra vez" and "Escolher outra imagem".
4. **Confirmar aposta**: the confirmation window (below). Nothing is written to the database before the owner presses the save button.
5. **Saved**: back to Hoje (or Múltiplas, see Entry) with a toast ("3 prognósticos e a múltipla registados"; "3 prognósticos registados" when only the predictions were kept).

The image is never stored, neither in Supabase Storage nor in the database. It lives only in the browser for the length of the import.

## Several images

Choosing (or dropping) two or more images opens a queue instead of a single read.

- **Queue**: one row per image, in the order chosen, with the thumbnail, what was read (the game for a single, "Múltipla · 3 prognósticos" and its games for a multiple; bookmaker, stake and total odd) and a state: "Em espera", "A ler…", "Sem avisos", "Com avisos" (with the reasons), "Erro" (with the read's error) or "Registado". Over the list, the count ("5 boletins") and a line per state ("2 sem avisos · 1 com avisos · 1 a ler").
- **Reading**: at most 3 reads run at once; the others wait. Each read counts towards the daily limit as usual. At most 20 images wait in a queue; more are left out with a note. A failed row offers "Tentar outra vez" (it reads again) and every row not saved or being read can be taken out of the queue ("Tirar da fila"). "Adicionar imagens" adds more images to the same queue.
- **Sem avisos**: a slip that only lacks the confidences, which the owner always chooses. It has a warning when a leg's event asks a question, a required field is missing, the reading was unsure about a field (including the date), no stake was read, a leg is already one of the owner's predictions (reused, made the real bet, or already logged), or a multiple has too few legs (`src/domain/slipQueue.ts`).
- **"Registar N sem avisos"** opens a sheet (modal on desktop) with those slips: per slip, its legs (game, the slip's text, odd), each with five confidence buttons, and for a multiple the "Guardar como" choice. "Confiança para todos" sets every leg at once; each leg can still be changed. The save button ("Registar 3 boletins") is enabled once every leg has a confidence. Slips are saved one after another, each exactly as the confirmation window would save it as read.
- **"Rever um a um"**, or tapping a ready row, opens the confirmation window for that slip, with its place in the queue in the title ("2 de 5"). The save button reads "Registar e seguinte" while another ready slip waits, and saving opens it; "Cancelar" reads "Rever depois" and goes back to the queue, dropping the window's edits.
- **Freshness**: every slip's matching context is reloaded before it is opened or saved when another slip was saved since it was loaded, so two slips on the same new game share one event. A "sem avisos" slip that now has a warning is not saved by the sheet and stays in the queue for review ("1 ficou para rever").
- **End**: when every slip in the queue is saved, a toast says how many ("4 boletins registados") and the import goes back as in [Flow](#flow) (Guardadas when a multiple was saved from Múltiplas). Taking out every row goes back to Enviar.

## Reading: `read-slip` Edge Function

- A Supabase Edge Function at `supabase/functions/read-slip/`. It calls the Claude API with the image and returns structured JSON. The function and the stores are the only places that leave the browser.
- **The Anthropic API key lives only in Supabase secrets** (`ANTHROPIC_API_KEY`, set with `supabase secrets set`). It never appears in the repo, in `.env`, or in the frontend bundle. The frontend calls the function with the user's session (`supabase.functions.invoke`), and the function rejects calls without a valid JWT.
- Limits: images over 5 MB are rejected; at most 30 reads per user per day (counted in the function), to cap cost.
- **Model**: chosen by the owner in Definições ("Leitura de boletins", `user_settings.slip_model`). The function maps each choice to a Claude model in `config.ts`; the browser only sends the choice, never a model id, and any other value is rejected.

  | Choice                         | Model      | Effort | Rough cost per slip |
  | ------------------------------ | ---------- | ------ | ------------------- |
  | `economy` (Económico, default) | Haiku 5.5  | low    | ~0.1 cent           |
  | `balanced` (Equilibrado)       | Sonnet 5.5 | low    | ~2 cents            |
  | `best` (Máximo)                | Opus 5.5   | medium | 5–10 cents          |

  A request may name another choice for that one read (`model` in the body), for a "Ler com mais cuidado" retry. Sonnet and Opus use the API's server-side fallback on a refusal; Haiku has none.

- **Usage**: each row in `slip_reads` keeps the Claude model id and the input and output tokens of the read, so the real cost can be checked. Only those two token columns can be updated; the read's time cannot.
  - Definições shows, per choice, the average cost of its last 3 reads with tokens (`src/domain/slipCost.ts`): tokens × the model's list price in USD per million tokens (Haiku 5.5 $0.10 / $0.50, $0.50 / $2.50 above 100K input tokens; Sonnet 5.5 $2 / $10; Opus 5.5 $4 / $20). A model in `config.ts` must have a price there (a test checks it); reads of a model with no price are not counted. A read served by a fallback model is priced as the configured one.
  - A read is counted in `slip_reads` (only `user_id` and the time) before the model is called, so failed reads count too. The day is the UTC day.
  - The owner can read and insert `slip_reads` rows but not change or delete them.
- Deploying the function is a manual step for the owner (`supabase functions deploy read-slip --use-api`, because it imports `src/domain/`); CI only type-checks and tests it. Setup steps: `supabase/functions/read-slip/README.md`.
- The model and its effort are set in `supabase/functions/read-slip/config.ts`. The answer is constrained with structured output (JSON Schema from the Zod schema) and validated again after.
- The prompt maps what it reads onto the [market catalogue](domain.md#markets) and returns, for each field, whether it is sure.
- After validation, each leg is checked in code, the same in the function and in the browser (`checkLeg` in `src/domain/slipRead.ts`):
  - **Event-name markets**: market words before the teams ("Cantos Marítimo - Cantos Santa Clara", "Corners …", "Cartões …", "Cartões amarelos …") are taken off the team names and set the market (corners, cards, yellow_cards). A period after the game ("1.ª parte", "1st half", "2.ª parte") sets the period. A market or period changed this way is added to `unsure`. The prompt also explains this pattern, with Portuguese wording.
  - **Catalogue rules**: fields that break the catalogue's rules are added to `unsure`: a type the market does not have, a selection the type does not allow, a missing or off-step line, an odd of 1 or less, and a kickoff that is missing or not a date.

Request: `{ image, mediaType: 'image/jpeg', timeZone? }`, the image as base64 and the browser's IANA time zone, so dates on the slip are read in it (UTC when missing or unknown).

Errors answer `{ error }` with a code the UI translates: `invalid_request` (400), `image_too_large` (413), `daily_limit` (429), `read_failed` (502, no answer or one that fails validation), `unavailable` (503, Claude API or database error). A call without a valid session gets 401.

Response shape (`src/domain/slipRead.ts`, validated with Zod on both sides; anything that fails validation is treated as a failed read):

```ts
interface SlipRead {
  kind: 'single' | 'multiple'
  bookmaker: string | null
  stake: number | null // in currency, as printed on the slip
  totalOdd: number | null
  status: 'pending' | 'won' | 'lost' | 'void' | null
  legs: SlipLeg[]
}

interface SlipLeg {
  rawText: string // the slip's own words for the leg, shown as "Na casa:"
  homeTeam: string
  awayTeam: string
  league: string | null
  kickoffAt: string | null // ISO; null when the slip shows no date
  timing: 'pre' | 'live' | null
  market: Market | null // catalogue keys
  betType: BetType | null
  period: MatchPeriod | null
  selection: string | null // catalogue selection code as stored (`over`, `home_under`…)
  line: number | null
  odd: number | null
  status: 'pending' | 'won' | 'lost' | 'void' | null
  unsure: (keyof SlipLeg)[] // fields the model is not sure about
}
```

## Matching events and teams

Pure functions in `src/domain/slipImport.ts`, with tests.

- **Team names are normalised** before comparing: lower case, accents removed, punctuation and extra spaces removed, and common club affixes dropped (`fc`, `sc`, `cf`, `cd`, `sl`, `ac`, `afc`, `sad`, and similar).
- **Two team names match** when, after normalising:
  - they are equal;
  - one contains the other as whole words ("Braga" and "SC Braga");
  - one abbreviates the other word by word ("Man Utd" and "Manchester United"): a word of three or more letters matches a longer word it starts ("Inter", "Internazionale"), and a word of three or four letters also matches a longer word with the same first letter that holds its letters in order ("Utd", "United");
  - or the slip name is a saved alias of the app team (`team_aliases`, same normalisation).
- **Same day** means the same calendar date of `kickoff_at` in the browser's time zone. When the slip has no date, the candidates are games from yesterday to seven days ahead, and the date becomes an unsure field.
- **Event match**, for each leg, against the owner's events on the same day:
  - **Both teams match one event** (home and away in either order): the leg is linked to that event. Note "Ligado a um evento que já tens".
  - **Only one team matches** an event on that day: the leg asks **"Este evento já existe na app?"** and shows the slip's game next to the app's ("Na casa: Sporting CP – Rio Ave", "Na app: Sporting – Rio Ave FC"), with "Sim, é o mesmo jogo" and "Não, é outro jogo". Yes links the leg and, on save, stores the slip's spelling of the other team as an alias of the app team, so the next import links it on its own. No makes a new event. Matching on one team is on purpose: slips write names in other languages or abbreviated, and requiring both names would miss real duplicates.
  - **No match**: a new event, with "Novo evento" on the card. New teams and leagues are created on save, reusing existing teams by the same name rule, and existing leagues by name or saved alias (`league_aliases`, ignoring case).
  - Several candidate events: the question lists them, nearest kickoff first, plus "Não, é outro jogo".
  - Several events that match both teams (possible on a slip with no date) also ask, instead of linking.
  - `buildImportPlan` turns a read, the Boletim card and the owner's answers per leg into the window's plan (event state, duplicate state, unsure fields, what is missing) and the rows saving writes, in the order of [Saving](#saving). New rows refer to each other by key until they are written.

## Duplicate predictions

Once a leg is linked to an existing event, it is compared with that event's predictions. A **duplicate** has the same market, bet type, period, selection and line (the odd and the timing may differ).

- **Leg of a multiple**: the leg reuses the existing prediction (no new row). `multiple_legs.odd_at_selection` takes the slip's odd. Note: "Já tens este prognóstico · a perna usa o que existe".
- **Single, existing prediction not punter**: the existing prediction becomes the real bet: `is_punter = true`, `stake_units` and `bookmaker` from the slip, and `odd` from the slip when it differs (both shown). Its confidence and `probability` stay as they are. The save button reads "Marcar como aposta real".
- **Single, existing prediction already punter**: the bet is already logged. The card says "Esta aposta já está registada" and the save button is disabled for that card; "Tirar da importação" removes it.
- The confidence of a reused prediction comes from the existing row and is shown read-only.

## Confirmation window

- **Desktop**: a modal over a scrim. The image is on the left, at full height, and scrolls on its own. The cards are on the right.
- **Phone**: a full-screen sheet. A "Ver imagem" toggle at the top shows the image.

### Boletim card

- **Casa de apostas**: chips with the bookmakers already used, plus the one read. Free text is also allowed.
- **Valor apostado**: a € stepper, with the units shown next to it (converted with `unit_value`). Stored in units.
- **Estado**: chips "Em aberto", "Ganha", "Perdida", "Nula".
- **Odd total** and **Retorno possível** (stake × odd total).
- An "Aposta real · Punter" tile (always on for an import).
- For a multiple, a note says that the stake belongs to the multiple and that the legs have no stake of their own.

### Prediction cards

One card per leg, in slip order:

- **Header**: game, kickoff, league.
- **"Na casa:"**: the slip's original text (`rawText`).
- **Event state**: one of
  - the question (amber, `amber-soft`);
  - the linked note;
  - the new-event note.
- **Duplicate notice**, when one applies.
- **Campos a confirmar**: a quick amber block with only the fields the reading was unsure about (for example Tipo and Linha), each with its normal control, and an "Está certo" button that clears the block.
- **Confiança**: always visible and required (five buttons, as on Registo). It is never read from the slip, because only the owner knows it.
- **"Editar campos"** opens the full Registo field set for that leg:
  - Evento, with "Trocar". Trocar opens a search over the owner's events, with the candidates for that day first and "+ Novo evento «Sporting CP – Rio Ave»" at the end.
  - Momento (Pré-jogo or Live), Mercado, Tipo, Período, Seleção, Linha, Odd, Confiança, notes.
  - "Tirar da múltipla" (or "Tirar da importação" on a single).
  - "Concluído" closes it.

### Guardar como (multiple slips)

The last card, under the prediction cards: a segmented control "Múltipla e prognósticos" (default) | "Só prognósticos", with a hint under it.

- **Só prognósticos** is for a slip that is not the owner's (someone shared it): the multiple is not saved, and every leg is saved as a prediction on its own, as described under [Saving](#saving).
- The Boletim card then hides the stake, the status, the odd total, the possible return, the punter tile and the multiple note, and says "Só os prognósticos: sem valor apostado e sem aposta real."
- A leg that is already one of the owner's predictions writes nothing: "Já tens este prognóstico · não é registado outra vez". "Tirar da múltipla" reads "Tirar da importação".
- The stake is not required, and one leg is enough. When every leg is already a prediction, nothing can be saved: "Já tens todos estes prognósticos."

### Footer

- A line saying what is still missing ("Falta responder a 1 pergunta e escolher 2 confianças").
- "Cancelar" and the save button: "Registar 3 prognósticos e a múltipla", "Registar 3 prognósticos" with Só prognósticos, or "Registar prognóstico" for a single.
- Saving is disabled until every event question is answered, every leg has a confidence, every required field is filled, and the stake is above 0 (not needed with Só prognósticos).

## Saving

- One store action writes everything, in this order:
  1. leagues and teams;
  2. events;
  3. aliases;
  4. predictions;
  5. the multiple and its legs.
- If a step fails, the rows written before it are deleted and the window stays open with the error.
- **New predictions**:
  - `probability` comes from the confidence anchors at save time, as in Registo.
  - On a single, `is_punter = true`, with `stake_units` and `bookmaker` from the slip.
  - In a multiple, legs are not punter and have no stake.
  - With Só prognósticos, the same: not punter, no stake, no bookmaker; and no multiple is written.
  - `status` comes from the leg (pending when unknown). `settled_at` is set when the status is not pending.
- **The multiple**:
  - `origin = 'manual'` and every leg's `origin = 'manual'`.
  - `is_placed = true`, with `stake_units` from the slip.
  - `total_odd` from the slip, because boosts can make it differ from the product of the legs.
  - `status` from the Boletim card.
  - `bookmaker` from the slip.
- **Migration** for this phase: `multiples.bookmaker text` (nullable). Predictions already have `bookmaker`.
