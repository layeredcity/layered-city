# Events refresh (weekly)

The Events section is a pilot for **Vienna, Berlin, London, Paris and Rome**. Once a
week, a scheduled session rewrites `src/data/events.json` with what's on in each city
over the next four weeks. The app drops past events by itself, so nothing breaks
between refreshes.

Run every step for each city in turn: `vienna` → key `"Vienna"`, `berlin` → key
`"Berlin"`, `london` → key `"London"`, `paris` → key `"Paris"`, `rome` → key `"Rome"`
in `src/data/events.json`. `<city>` below is the lower-case folder name. A city's key
must match its name in the app exactly. To add a city, create
`events/sources/<city>.json` and `events/venues/<city>.json` and add it to the list
above.

## 0. Full or light refresh

Each city's key has a `fullRefresh` date (YYYY-MM-DD).

- **Full refresh** when `fullRefresh` is missing or 28 or more days before today:
  re-check every entry, as described below, and set `fullRefresh` to today.
- **Light refresh** otherwise. Rebuild the dated stage and music entries (Opera,
  Ballet, Classical, Jazz, Concert, Theatre, Dance, Film, Talk) from this week's
  files as usual. Carry over exhibitions, markets, festivals, traditions and
  weekly regulars unchanged unless they have ended, this week's files show a
  change, or one closes within the new window (add "Last chance!"). Add new
  slow-changing entries only when you come across them. Leave `fullRefresh` as it is.

## 1. Get fresh source pages

Don't open web pages yourself: WebFetch asks the owner for approval on every URL.
A GitHub job does the fetching instead and commits the page text to
`events/raw/<city>/`. It runs early on Sunday, but GitHub often delays scheduled
runs by hours, so always check the dates.

1. `git pull --rebase origin main`
2. Look at `fetched` in `events/raw/<city>/_status.json`. If it is more than 2 days
   old, trigger a fetch (this fetches every city at once):
   - `date -u > events/run-fetch`, then commit and push.
   - Poll `https://api.github.com/repos/layeredcity/layered-city/actions/runs?per_page=1&event=push`
     with curl until `status` is `completed`, then pull.
3. `events/raw/<city>/_status.json` lists each source with `ok`, its HTTP status,
   size, how many date-like strings it has (`dates`), how it was fetched (`via`:
   a plain fetch, or headless Chromium when the plain fetch failed or came back
   thin) and `failStreak`, the number of runs in a row it has failed.
   `events/raw/_health.json` summarises failing sources for every city, with
   `criticalFailing` and `repeatedFailing` (2+ runs). `*.txt` holds the page text,
   with links shown as `⟨url⟩`. `*.events.json` holds structured event data:
   schema.org Events from the page, or the events in an iCal feed.
4. Fix failing sources in `events/sources/<city>.json`, starting with critical ones
   and anything failing 2+ runs:
   - A page that loads but has no listings (a JavaScript shell): set `"render": true`.
   - A moved page or a 404: replace the URL. The homepage's links (in the `.txt`)
     usually show the right listing page.
   - A page that is genuinely not a dated listing (a market's opening hours): set
     `"minDates": 0` so it isn't counted as failing.
   - A site that refuses automated fetches every week, even in the browser: replace
     it with another source for the same venue or events (the tourist board, a
     listings site), and drop it.
   - Prefer structured sources when a venue offers them: an iCal (`.ics`) feed, or
     pages with schema.org Event data (`structuredEvents` > 0). They are more
     reliable and cheaper to read than page text.
   - Mark a source `"critical": true` if the city's list can't do without it (the
     main opera house, concert hall, theater and museums, and the tourist board).
   Pushing a change to `events/sources/` refetches every city automatically.
5. If a critical source still fails after one fix-and-refetch, carry over that
   venue's entries from last week only where an earlier fetch of the same source
   (in git history) confirms the dates, and say so in the summary.

You can use WebSearch to find candidates or a source the job doesn't cover yet.
Search results show only titles and URLs, so every date, time and venue must
come from a raw source file. If something looks good but isn't covered, add its
URL to `events/sources/<city>.json`, refetch and read it.

## 2. Choose events

The window runs from today to 28 days out. Aim for 25–40 entries.

- **Who it's for:** a curious, well-read English-speaking traveller who likes
  culture, food, history and design, and who'd rather see what locals go to than
  a tourist show.
- **Leave out:** costumed "Mozart concert" sellers, hop-on/off and other
  permanent tourist products, private or trade events, kids-only events, and
  anything sold out with no returns or standing places.
- **Aim for a mix:**
  - opera and ballet (pick standout productions, not every night);
  - concerts (classical, jazz, Wienerlied, pop/rock at real venues);
  - theatre and dance, flagging anything with English subtitles or in English;
  - film festivals and special screenings;
  - exhibitions (new openings, plus anything closing within the window, with
    "last chance" in the copy);
  - seasonal and public traditions (holidays, markets, Martinigansl goose season,
    Heuriger, ball season);
  - talks, design fairs and free things.
- **One-off events beat long runs.** For opera and theatre, list a production
  once, on its next date, and give the other dates in `dateNote`.
- **Long runs:** an exhibition, festival or market lasting longer than the
  window is one entry with `start` and `end`. The app shows it under "On now".

### Weekly regulars

Include a few things that happen on fixed weekdays and that a visitor would plan
around: a Saturday flea market, farmers' market days, the Boys' Choir Sunday
mass. Leave out places that are simply open every day (the Naschmarkt itself, a
museum's normal hours); those aren't events. Keep it selective, at around 4–8
regulars. Each one needs a source page in `events/sources/<city>.json` that
confirms its days, hours and exceptions.

A regular is one entry with `repeat: { "weekdays": ["Sat"], "except":
["YYYY-MM-DD"] }`, plus its season in `start`/`end` (use the season the source
gives; if it gives none, run to the end of the window). The app lists it under
every matching day in the next four weeks, mixed in with the dated events, and
shows "Every Saturday" on the calendar line. Don't set `dateNote` to repeat
that. Something that runs on only some weeks (the choir's Friday concerts run
on 13 Fridays a season) is not a regular: list each confirmed date as a normal
event instead.

## 3. Format

`src/data/events.json` is keyed by city name:

```json
{
  "Vienna": {
    "updated": "YYYY-MM-DD",
    "fullRefresh": "YYYY-MM-DD",
    "events": [
      {
        "id": "viennale-2026",
        "title": "Viennale",
        "category": "Film",
        "start": "2026-10-22",
        "end": "2026-11-03",
        "time": "",
        "hours": "",
        "dateNote": "Opening film Oct 22, 21:30",
        "venueNote": "",
        "venue": "Gartenbaukino",
        "description": "…",
        "why": "…",
        "url": "https://…",
        "linkLabel": "Programme and tickets",
        "language": "Original language with English subtitles",
        "source": "viennale"
      }
    ]
  }
}
```

- **`id`:** a stable slug. Keep the same id for the same event across refreshes.
- **`title`:** the event's title as the venue gives it, in the original
  language.
- **`titleEnglish`:** an English title for any title that isn't already English,
  such as "The Flying Dutchman" for Der fliegende Holländer or "Austrian National
  Day" for Nationalfeiertag. Use the established English title of a work when one
  exists (Wilder's Wir sind noch einmal davongekommen is The Skin of Our Teeth).
  The app shows it first, with the original in brackets underneath. Leave it out
  when the title is already English or is a name (Otello, Hotel Savoy).
- **`category`:** one of Opera, Ballet, Classical, Jazz, Concert, Theatre, Dance,
  Film, Exhibition, Festival, Market, Food & drink, Tradition, Talk, Design, Sport,
  Free.
  The app groups these into chips: Music (Opera, Classical, Jazz, Concert), Art
  (Exhibition, Design), Stage (Theatre, Ballet, Dance), Film, and Around town
  (everything else). Pick the category a visitor would look under: Wien Modern
  is music, so use Concert rather than Festival. When the category alone would
  put an event in the wrong chip, add `group` (one of the chip names) to place it:
  a film director’s talk gets `"group": "Film"`, and Vienna Art Week gets
  `"group": "Art"`.
- **Dates:**
  - `start` and `end` are `YYYY-MM-DD`; leave `end` out for a single date.
  - `time` is `"HH:MM"` (24h), or empty.
- **`hours`:** the time or opening hours only, such as "19:30", "19:00–22:15",
  "Daily 10:00–21:00" or "Doors 19:00". Leave it empty if the source gives no time.
  Never repeat the date here: the app shows the date from `start`/`end`.
- **`dateNote`:** extra date information, shown next to the calendar icon beside
  the date box. Examples: "Also Oct 22, 25, 28, 30", "Last chance! Closes on Oct 29"
  (for anything closing within the window), "Premiere", "One night only",
  "Opens Nov 6", "Next Oct 24". Join several with " · ". Write dates as "Oct 29",
  not "29 Oct". Leave it empty if there's nothing beyond the date itself.
- **`venueNote`:** optional words that follow the venue on the pin line, in lower
  case, such as "main hall" or "festival centre in the old radio building".
- **`price`:** what it costs, as the source gives it, such as "€32–125", "Free",
  "€6–74 · standing places from €5" or "Free on Sun Oct 25". Leave it empty if
  the source doesn't say. Never guess a price. Use the local currency as the
  source gives it ("£15–95" in London).
- **No other metadata.** Every extra detail belongs in a field above (date info in
  `dateNote`, cost in `price`, hall in `venueNote`, hours in `hours`), in the
  description or why, or nowhere. Leave out anything already said elsewhere,
  such as subtitles already covered by `language`, plus trivia like "also
  livestreamed". Keep `language` short ("Language not confirmed", "Sung in
  Italian, subtitles not confirmed"). `linkLabel` is plain English: "Tickets",
  "Event page", "Exhibition page", "Programme".
- **`lat` / `lon`:** the venue's coordinates (4 decimals), which put the event on
  the map. Take them from `events/venues/<city>.json`. For a new venue, add it to
  that file with its real coordinates (Wikipedia or OpenStreetMap, which you may
  find via WebSearch, or a landmark you know precisely). If you aren't sure of a
  venue's location to within about 100 m, leave its coordinates out; the event
  still shows in the list, just without a pin. Events at "Various venues" get no
  coordinates; they still show in the list.
- **`venue`:** the plain name a map search will find, such as "Musikverein" or
  "Wiener Staatsoper".
- **`description`:** at most 220 characters. Say what it is, naming the work,
  composer, director, artist or band, with a few words introducing people the
  reader may not know.
- **`why`:** one sentence, at most 160 characters, on why a traveller might want
  to go. It should be specific, such as the only chance to hear X, the way
  Viennese actually spend the holiday, or standing places from €15. Don't write
  "a must-see" or "unforgettable".
- **`language`:** required, and always explicit, so nobody has to wonder. Examples:
  "In English", "In German, no English", "In German with English subtitles",
  "Sung in Italian, English subtitles on the seat screens", "Original language with
  English subtitles", "No language needed" (instrumental music, dance, most
  exhibitions). Base it on a raw source file. If the source doesn't say, write
  "Language not confirmed, check before booking". Never guess about subtitles or
  subtitles. The language a work is sung or performed in is a fact about the
  work, though, so state it ("Sung in Italian. Subtitles not confirmed, check
  before booking"; "Sung in English" for Handel’s English oratorios; "In English"
  for an English-speaking band).
- **`url`:** the event's own page from the raw source file, or the listing page if
  the event has none. Never build a URL by hand.
- **`source`:** the raw file the dates came from, for checking.

## Voice: plain-spoken, for someone who knows nothing about it

Assume the reader knows nothing about the art form, the venue or the people.
Don't assume or imply they know opera, film history or Vienna. Write the way you'd
tell a friend about it over coffee, not the way a programme note reads.

- **Lead with what it actually is and what you'll experience:** "A comic opera
  about a girl raised by an army regiment. Light, silly and easy to follow, even
  if you’ve never been to an opera." Not a list of the cast and creative team.
- **Use few names.** Mention a person only if a traveller would recognise them or
  needs them, and then say in plain words who they are and why they matter to
  the reader. One name per entry at most is a good default; often none. No
  conductors, directors or casts unless one is famous to non-fans (Jonas
  Kaufmann can stay, as "one of the world’s best-known tenors").
- **No insider trivia** (nine high Cs, founding histories, who initiated what).
- **Say "subtitles", not "surtitles".** Surtitles is the theatre term for text
  shown above the stage, but most travellers know the plain word.
- **Explain places.** Never use a hall or room name on its own ("Metallener Saal");
  say what and where it is, or just name the building ("at the Konzerthaus").
  Explain German terms (Stehplatz = standing place, Heuriger = wine tavern).
- **Keep it short and light:** one or two short sentences, no stacked clauses, no
  semicolons, and fewer than about three proper nouns per entry.
- **`why`:** one plain sentence on what's in it for a visitor, such as a chance to
  hear the director of an Oscar winner in person, the cheapest way into the opera,
  or what Viennese actually do on the holiday.

Before and after:

- **Too dense:** “Austria’s biggest festival of contemporary music, founded in
  1988 at the initiative of Claudio Abbado, with a month of events across the
  city.”
  **Better:** “A month of new and experimental music in concert halls, clubs and
  churches around the city. Expect anything from orchestras to sound
  installations.”
- **Too dense:** “Donizetti’s comedy in Laurent Pelly’s production, with Erin
  Morley and Xabier Anduaga; Evelino Pidò conducts.”
  **Better:** “A comic opera about a girl raised by a regiment of soldiers. It’s
  short, funny and a gentle first opera.”
- **Good:** “A chance to hear a key figure of German film in person.” (Just make
  sure `language` says whether the talk is in English.)

Style: plain, dry, factual and warm, with curly quotes (’ “ ”). No salesy words
("hidden gem", "must-see", "delightful", "charming", "fun"). **Never invent a date,
time, price or event.** If the sources don't confirm it, leave it out.

## 4. Validate and publish

- Check with python:
  - the JSON parses;
  - every entry with a single venue has lat and lon; every entry has id, title, category, start, venue, language, description, why and url;
  - dates are valid and `end` ≥ `start`;
  - every entry overlaps the window;
  - description and why are within their length limits;
  - no ids are duplicated.
- Set `updated` to today (and `fullRefresh` on a full refresh). Sort the events by `start`.
- Commit only `src/data/events.json` and any `events/sources/` or `events/venues/` changes, with the
  message "Refresh events" and the attribution lines. Then run
  `git pull --rebase origin main && git push origin HEAD:main`. Netlify deploys on
  push.
- Finish with a short summary per city: full or light refresh, 5–8 new highlights
  in one line each, and any source that failed (critical ones and repeat failures
  first, with what you changed).
