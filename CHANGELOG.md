# Changelog

All notable changes to CookTrace are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

---

## [Unreleased]

### Fixed

- **Cookbooks can be shared with other users again.** The cookbook sharing dialog read the peer list under the wrong field names, so selecting a user sent an empty id and the grant failed. It now uses each user's id and display name, as recipe sharing does. Thanks @jesusjmma (#134).
- **Brackets inside brackets in an imported ingredient go to the note.** "1 onion (, diced (or 1 teaspoon onion powder))" left "onion)" as the name, so the pantry got an item called that. Thanks @tmzhuang for the recipes ([discussion #57](https://github.com/TraceApps/cooktrace/discussions/57)).

### Security

- **The app's single sign-on link is only shown again to the browser that started the sign-in.** In the 1.5.0 dev builds the link back to the Android app was offered a second time to anyone who knew that sign-in's address, so a person who got someone to open a sign-in they had started could end up with that person's session. Servers with single sign-on set up were affected. Thanks @Cosmess for the report.
- **Sessions are never signed with a value anyone can read.** A server started without `JWT_SECRET`, or with the placeholder from the examples, signed sessions with a public value, so anyone could sign in as an administrator. Such a server now makes its own secret the first time it starts and keeps it in `session-secret.key` next to the database; everyone signs in once more. Keys and tokens it had stored under the public value (single sign-on client secrets and the keys saved in Settings) are locked again with its own secret at the next start. Servers with their own `JWT_SECRET` were not affected and change nothing. The example values once shown for `RECOVERY_TOKEN` and `TOKEN_ENC_KEY` are treated the same way: a `RECOVERY_TOKEN` copied from an example no longer works for Locked Out? until you set your own. Thanks @furkan-arslan-sec for the report.
- **Single sign-on never links itself to an account by an email the account set itself.** Confirming a changed email with your password proved the account was yours, not the address, so an account could name someone else's address and receive that person's first single sign-on. The same goes for an account made at first single sign-on with an email the provider didn't mark as verified. To use single sign-on with an email you added or changed yourself, link the provider in Profile > Linked Accounts. An email an account set and confirmed before this update can't be told apart from one it was given, so admins with single sign-on may want to look over the emails in User Management once. Thanks @zachariah-mithani, @abdelrahmanwesamgad, @Cosmess and @danielmarinhom for the reports.
- **An invite only works while the admin who made it is still an admin.** An invite link kept working for its 7 days after the admin who made it was demoted or removed, so a former admin could come back through a link made earlier, as an admin if the invite said so. Invites from someone who is no longer an admin are refused and removed. A password reset link also stops working once the password is changed another way, and does nothing while password sign-in is turned off. Thanks @danielmarinhom for the report.
- **Signing out ends that session on the server too.** Sign Out used to clear the session on your device only, so a copy of it kept working until it ran out. The server now refuses a signed-out session right away, from the web app, the Android app and Disconnect alike.
- **Dependency updates:** `parse5` 8.1.1 and `css-what` 8.1.0 on the server, the packages that read a recipe page's HTML (high and moderate advisories: a crafted page could stall the import). The `domutils` advisories stay open: its fixed version doesn't work with the current `cheerio`.

---

## [1.5.0-dev08] - 2026-12-29 (pre-release)

### Added

- **Paste a whole list of ingredients or steps into a recipe.** Paste in the recipe editor sorts it for you: section names, amounts, units and notes for ingredients, titles and text for steps. A whole recipe works too, each part in its place, and you see the result before adding it. It needs no AI and works offline. Thanks @ForgetfulMagnet (#128).

### Changed

- **A recipe shows its checkboxes only while you cook.** Before Cook Mode the ingredient and kitchen gear boxes looked usable but did nothing when tapped. Now there's a dot in their place, and the step numbers no longer act like buttons either. Thanks @sreich (#129).

### Fixed

- **An imported recipe keeps its own language.** Trace could write one from a picture, a file, a scanned cookbook or a web page in English, whatever language it was in. It's now told to copy the recipe's words as they are. Thanks @ForgetfulMagnet (#127).
- **The Recipes list stays as you left it when you open a recipe and come back.** The search, the filters and the tab were lost. They now stay until you leave Recipes or tap a recipe's category label. Thanks @sreich (#130, #131).
- **Ingredient lines with a decimal comma are read right.** "1,5 kg" now becomes 1.5 kg in every import.
- **Recipe categories work in the Android app.** Choosing one in Recipes showed an empty list, and a recipe didn't show the one it has.

---

## [1.5.0-dev07] - 2026-12-27 (pre-release)

### Changed

- **Current AI models in Trace.** The model list has Claude Sonnet 5.6, Opus 5.6 and Fable 5.2. OpenAI shuts GPT-4o and GPT-4o mini down on January 14, 2027, so they're off the list, and one you chose earlier is sent as GPT-6 Luna, the replacement OpenAI names.

### Fixed

- **Newer Claude models finish long questions in Trace.** One that used every lookup Trace is allowed ended in an error instead of an answer, because Trace changed its instructions partway, which these models refuse.
- **Trace says when Claude's safety check stopped a reply.** It called the answer empty, or showed the unfinished part.
- **The app no longer flashes the internal names of its texts while it opens**, such as `routes.diary.title` for Diary.
- **A shared recipe link opens even when its language file can't load.** The page stayed blank; now it's in English.

---

## [1.5.0-dev06] - 2026-12-27 (pre-release)

### Fixed

- **The Android app without a server can restore its own backups.** It made backups that no screen could open. Settings > Backup & Restore now has Export Backup ZIP and Restore From ZIP on the phone: everything comes back, pictures and settings too, and a restore that can't finish changes nothing.
- **The Android app's files reach Documents on Android 10.** It couldn't write there, so scheduled backups were never saved. Android asks once for access to files.
- **Backups made on the phone no longer hold keys or passwords.** AI and food search keys, passwords and notification tokens are left out of the file; a restore keeps the ones already on the phone.
- **Restore refuses a backup that isn't CookTrace's.** Uploading another Trace app's backup, or one made on the phone, emptied the server and replaced its accounts. A restore that fails now leaves everything as it was, and one with rows it couldn't bring back says how many.
- **Full Backup holds your pictures and files on a server without `UPLOADS_PATH` set.** It looked in the wrong folder and left them out without saying so. The setup in the README sets it, and those backups were fine. If yours doesn't, make a new backup after updating.
- **Sign-in providers come back from an older Full Backup.** They were left out without a word.
- **Clear All Data clears everything it names.** Cookbooks, comments, recipe history and chats stayed behind, on a server and on the phone, and on a server without accounts too. So did the pictures on the phone. It now asks with a list of what goes and what stays.
- **Clear All Settings stops reminders for good.** The server kept using the cleared notification settings.
- **Settings search finds every setting by its name**, in the language the app is in. Most, such as Full Name or Session Duration, were found only under other words, or not at all, and opening one now scrolls to it.
- **Export JSON on a connected phone includes changes not sent yet**, and works while the server can't be reached.

### Security

- **Usernames and email addresses are always shown as plain text** on the Forgot Password, Reset Password and Accept Invite pages. One written as HTML could change the page.

---

## [1.5.0-dev05] - 2026-12-27 (pre-release)

### Added

- **All of CookTrace in Russian** ([#126](https://github.com/TraceApps/cooktrace/pull/126), by @pshakhmin). Pick Русский in Settings > Regional & Units, or it follows your browser or phone.
- **Scan Label reads pictures you already have** ([nutritrace#354](https://github.com/TraceApps/nutritrace/issues/354), thanks @duplaja). On a phone or tablet it now asks for Camera or Gallery, so a screenshot or an earlier photo of a nutrition label fills in a pantry item too. Before, it only opened the camera.

### Fixed

- **Export JSON holds your recipes, and Import JSON brings them in.** On a server, Settings > Backup & Restore > Export JSON saved only your settings, whatever it said: no recipes, pantry, diary or shopping list. If you kept one as a backup, make a new one. It now holds everything of yours except pictures, passwords, keys and public links, and Import JSON adds a file to what you have, linked up as it was and never twice. It also works between a server and the Android app's Use Locally mode, where Import JSON used to replace everything on the phone while saying it wouldn't. Full Backup was not affected. [How it works](https://traceapps.github.io/docs/cooktrace/import/#portable-json-export-and-import)
- **A restored Full Backup keeps track of email addresses not confirmed yet.** An address changed in Profile and not confirmed counted as confirmed after a restore.
- **Restoring a backup made before v1.5.0 keeps each recipe's current version in its history.** Restored over recipes that already had a history, the version a recipe holds now was missing from it.
- **More of Settings can be found by searching.** Words such as "time format", "session duration", "Italian" or "permission" found nothing or the wrong section.
- **A pinch or a dash counts toward a recipe's nutrition** ([#113](https://github.com/TraceApps/cooktrace/issues/113), thanks @Neliel999). Recompute From Pantry left them out and offered Set N g/cup, which didn't help. Once the pantry item has a density, a pinch counts as 1/16 tsp and a dash as 1/8. On the label's serving weight, each pinch or dash had counted as a whole pantry serving (often 100 g). The shopping list still keeps them apart from teaspoons.
- **Saving a recalculated nutrition says how many ingredients counted.** It always said 0 of 0.
- **"1.5 hours" imports as 90 minutes**, not 300, and "1h30" as 90, not 60.
- **A teaspoon in a Russian recipe is not an hour timer.** "1 ч. л. соли" no longer offers a one-hour timer on the recipe page or the watch. Russian recipe times such as `1 ч 30 мин` and `1,5 часа` also import as written instead of as one minute.
- **Nutrition fields show the new values at once.** After Scan Label, or after changing a serving size linked to its nutrition, a pantry item's fields kept the old numbers on screen until it was saved, though the right ones were stored.
- **Closing the picture picker no longer leaves Scan Label spinning.** In the browser, its button stayed on "Scanning…" until the item was reopened.
- **Scan Label sends a very large photo smaller.** In the browser it went out at full size, which some AI providers refuse.
- **Searching for a brand and a product finds it on Open Food Facts.** "silk unsweetened almond milk" found nothing, and "great value whole milk" only a mozzarella, because Open Food Facts looks for all the words in the product's name and keeps the brand apart. The Pantry now looks for the brand too.
- **Brands read properly in search results.** Open Food Facts ones showed as "xx:great-value" instead of "Great Value", and USDA ones named the company ("Danone US LLC") instead of the brand ("Silk"). A USDA search that names a brand also lists that brand's products first.
- **The Diary's year of cooking opens on today** where it is wider than the screen, instead of on a year ago, and its statistics load in the Android app's Use Locally mode.
- **A missing picture is no longer saved as something else on the phone.** The server answered with the web app's page, which the Android app kept as the picture, so it stayed blank there even once the picture was back.
- **The Android app stays clear of the status and navigation bars, and of the keyboard.** On Android 15 or later with an older Android System WebView, the top of each screen sat under the clock and battery icons, the bottom under the navigation bar, and the keyboard covered the field being typed in. The keyboard plugin was undoing the part of the app that keeps clear of them.
- **The clock and battery icons stay readable in the Android app.** When the phone switched between light and dark with the app open, or the app was set to the other theme, they were black on dark or white on light until the app restarted. They now follow the theme the app is showing.

---

## [1.5.0-dev04] - 2026-12-23 (pre-release)

### Added

- **A local Open Food Facts mirror for the Pantry**, as NutriTrace has. With `OFF_LOCAL_DB` set, barcode scans and Pantry searches come from a copy of Open Food Facts on your own server: for a strict-egress or air-gapped network (`OFF_LOCAL_ONLY=1`), or to keep working when Open Food Facts is down. It keeps to the Search Country, and for the United States and Canada the country's own barcodes come first among equally good matches ([nutritrace#363](https://github.com/TraceApps/nutritrace/issues/363), thanks @kurbans). `OFF_LOCAL_COUNTRIES` keeps only some countries' products, for a file about a tenth of the size. Allergens, traces and the origin flag come from the mirror too, and **Refresh from OFF** still asks Open Food Facts itself. Settings > Food Sources > Open Food Facts shows its status, **Refresh Now** and **Auto-Refresh**. The server image is now based on Debian instead of Alpine, because DuckDB, which runs the mirror, has no Alpine build. See [the local mirror](https://traceapps.github.io/docs/cooktrace/off-mirror/).
- **All of CookTrace in Italian**, translated by defly91 on Weblate. Pick it in Settings > Regional & Units, or it follows your browser or phone.
- **The Diary opens on the view you last picked** ([#120](https://github.com/TraceApps/cooktrace/issues/120), by @tmzhuang). It always opened on List, so anyone who plans in Month had to switch every time. The List, Week, Month or Photos view you pick is remembered and travels with your account, like the Pantry's grid or list. A week opened from a recipe's Planned For line, or a month opened from the heatmap, doesn't change it.
- **MCP agents make, rename and delete cookbooks** ([#124](https://github.com/TraceApps/cooktrace/issues/124), by @tmzhuang). Agents could fill a cookbook but not make one, so "put my soups in a new Soups cookbook" stopped at the first step. New tools: `update_cookbook` (write tier) renames a cookbook or changes its description, and `create_cookbook` and `delete_cookbook` (destroy tier, `confirm: true`) make a regular cookbook and delete one. They follow the app's rules: a Sous Chef can rename a cookbook a kitchen shares with them, only its owner can delete it, and the recipes in a deleted cookbook stay.

### Changed

- **A smaller Docker image.** The compiler, pip and download caches used to build the server's parts no longer ship in the image, so it's about 570 MB instead of about 1,050 MB on amd64. Enhanced URL import (recipe-scrapers) is still built in.
- **The Diary list shows the next planned cook first** ([#119](https://github.com/TraceApps/cooktrace/issues/119), by @tmzhuang). Planned cooks sat above past ones but farthest-out first, so with a few weeks planned, tonight's cook was at the bottom of them. They now run soonest first, from today on; past cooks stay below, most recent first.

### Fixed

- **A sign-in provider's logo shows on the Android app's setup screen and in Settings, Server Connection.** When the logo is a file on your server (`/uploads/...`), these screens looked for it on the app itself, because no server is saved yet when they show; the logo stayed blank. They now load it from the server you entered.
- **Trace reads replies made of content blocks** (from [nutritrace#372](https://github.com/TraceApps/nutritrace/issues/372), fix by @BalderSKY). Mistral 5 Flash and some other models answer with a list of blocks (their thinking, then the text) instead of plain text, which showed as "[object Object]" or as an empty answer. Trace now reads the text and leaves the thinking out, and so does the AI step of recipe import.
- **A recipe's new or removed picture is saved in the Android app.** Choosing another main picture for a recipe, or removing it, showed in the editor and then went back to the old picture on Save, on the phone and on the server, because the save kept the stored picture over the one the editor sent. The picture is now kept by its own address (`/uploads/...` for the server's), never by the phone's offline copy, and a rating or a favorite still leaves it as it was.
- **Pictures, avatars and videos from a plain-HTTP server show in the Android app** (from [nutritrace#194](https://github.com/TraceApps/nutritrace/issues/194)). With the server entered by IP address, such as `http://192.168.1.20:3003`, Android's web view refused every recipe picture, step photo, cookbook cover, avatar and recipe video from it, and the app's logo too; only pictures already saved on the phone showed. The app now fetches them from your confirmed server itself, and the logo comes from the app. [Guide](https://traceapps.github.io/docs/getting-started/lan-http/#the-android-apps)
- **Single sign-on from the Android app works with Brave.** Brave didn't follow the server's redirect back to the app and loaded the sign-in's last step a second time, which said "Invalid or expired state", so the app never signed in. That second load now shows a page with an **Open CookTrace** button holding the same link; tapping it finishes signing in (from [nutritrace#364](https://github.com/TraceApps/nutritrace/issues/364)). Nothing changes in browsers that open the app by themselves.
- **No app menus on the signed-out pages.** Forgot Password, Reset Password and Accept Invite, opened signed out from an email or a link, showed the bottom tab bar (and on wider screens the side menu) with the app's tabs; they're now plain pages like the sign-in screen (from [nutritrace#368](https://github.com/TraceApps/nutritrace/issues/368)).
- **The Android app says when a reverse proxy blocks it, and the sign-in page can switch servers** (from [notetrace#48](https://github.com/TraceApps/notetrace/issues/48), thanks @Sinnertje). Behind a proxy that removes CookTrace's CORS headers (Cosmos Cloud does by default), signing in from the app's first run worked, then the app went back to the sign-in page every time, and only clearing its data let you enter another server. The app now checks this when you enter the server's address, in first-run setup and in Settings > Server Connection, and says what to change instead of going on; the sign-in page says it too, and an app already signed in says it once instead of looking offline. The sign-in page also has **Use a different server**, which does what Disconnect in Settings does. [Reverse proxy](https://traceapps.github.io/docs/getting-started/reverse-proxy/#android-cors)
- **Cook Mode timers read Romanian recipes.** A step such as "Coaceți 25-30 de minute" offered no timer, on the phone or the watch. Both now find Romanian times, "20 de minute" included.
- **The Pantry's Open Food Facts search works with a Search Country set** ([nutritrace#355](https://github.com/TraceApps/nutritrace/issues/355), thanks @apedroheringer). Open Food Facts renamed the country field its search uses and refused every search that named the old one, so with any country chosen in Settings the Pantry found nothing on Open Food Facts. It uses the new name, and if Open Food Facts refuses the country filter again, the Pantry searches without it and says the results are from every country. A search Open Food Facts, USDA or NutriTrace didn't answer now says so, instead of looking like no results, and a USDA key it refuses is named as the reason. A search with a quote, colon or bracket in it (`12" pizza`) no longer fails on Open Food Facts.
- **Single sign-on works with providers that sign with ES256 or EdDSA** (from [notetrace#47](https://github.com/TraceApps/notetrace/issues/47), thanks @bonsairobo). Signing in through a provider such as Kanidm, which signs its ID tokens with ES256, failed on the way back to CookTrace, because CookTrace only accepted RS256. It still uses RS256 when the provider offers it; a provider that doesn't list RS256 now gets its own algorithm, the first it lists (one signed with a key pair before one signed with the client secret). Providers already set up and backups need no change. `OIDC_ID_TOKEN_SIGNED_RESPONSE_ALG` (or `OIDC_PROVIDER_N_ID_TOKEN_SIGNED_RESPONSE_ALG`) picks one for a provider that lists several; a name the server doesn't know is ignored with a warning in the log. [Single sign-on](https://traceapps.github.io/docs/auth/oidc/#signing-algorithm)
- **The watch asks for its update permission itself.** The first watch update needs Install unknown apps, and Android's own screen for it sent a Pixel Watch to the top of Settings, where nothing showed where it is. CookTrace now shows Allow Updates: tap it and you land on CookTrace's own page, where Install unknown apps then OK is all it takes, and the update installs as you come back. [Updates](https://traceapps.github.io/docs/cooktrace/wear/#updates)
- **Trace uses its tools when the server sets it up** ([#117](https://github.com/TraceApps/cooktrace/issues/117), thanks @stevkan). With Trace set by environment variables (`AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`), its chat reached the model without any of its tools, so it couldn't look at the pantry, recipes or plan and said so. Each request now goes through the server, which adds its key and model, and the tools run in the app as with your own key. A photo attached to a message goes along too.
- **Settings shows what the server sets.** Settings > AI Assistant and Settings > Email showed their settings unlocked and editable even when environment variables set them: the switch off, your own provider, and an SMTP form with Save. They now show the lock, with the server's provider and model.

### Security

- **Dependencies updated** (hono and semver in the server; vite, tar and semver in the build tools) for advisories published since dev03.

---

## [1.5.0-dev03] - 2026-12-02 (pre-release)

### Added

- **Trace renames, translates and tidies pantry items** ([#114](https://github.com/TraceApps/cooktrace/issues/114), thanks @Neliel999). Trace could read the pantry but not change an item, so "translate my pantry to English" read it and stopped. It can now change the name, brand, notes or category of many items in one go, only what you asked; agents get the same with the MCP tool `update_pantry_item`.
- **Defaults for everyone** ([#93](https://github.com/TraceApps/cooktrace/issues/93), thanks @stupleb). An admin can pick the language, measurement system, energy unit, date and time format, and Open Food Facts search language and country that anyone who hasn't chosen their own starts with, in Settings > Users > Defaults for Everyone, or set them with `DEFAULT_*` environment variables, which lock them there. Without one, each device's own language and region decide: a British browser starts with metric, day-first dates and the 24-hour clock, and an Australian one with kilojoules. Food search stays worldwide unless an admin picks a country. A person's own choice always wins, and nothing is written into their settings, so a later change reaches everyone who still hasn't chosen. The setup wizard saves a measurement system only when you tap one. An account that never picked a unit or format now follows its device's region instead of the US defaults.
- **More for MCP agents: categories, favorites, ratings and cookbooks** ([#101](https://github.com/TraceApps/cooktrace/issues/101), thanks @sreich). `update_recipe` sets a recipe's category (by id or name), favorite and rating. New tools: `list_recipe_categories` and `list_cookbooks` to read, and `add_recipe_to_cookbook` and `remove_recipe_from_cookbook` (write tier) to change which recipes a cookbook holds, several at once. They follow the app's rules: a cookbook shared with you changes only if you're a Sous Chef in its kitchen, and a smart cookbook is refused, since its filter decides what's in it. `get_recipe` also lists the cookbooks a recipe is in.
- **MCP builds the shopping list from a recipe or the plan** ([#105](https://github.com/TraceApps/cooktrace/pull/105), thanks @Stasky745). New write tools `add_recipe_to_shopping_list` (scaled to `servings` when given) and `add_plan_to_shopping_list` (the planned cooks of a date range, default the next 7 days) do what the Shopping screen's add recipe and build from plan do: amounts of one ingredient add up, in-stock pantry items are skipped unless `only_missing` is false, and building the same week again replaces its share instead of doubling it.

### Fixed

- **Trace shows what it did, and never passes off a written-out tool step as an answer** ([#115](https://github.com/TraceApps/cooktrace/issues/115), thanks @Neliel999). Trace showed a tool call some models write out as text (like `get_pantry()`) as if it were the answer, though nothing ran, and never said which tools a reply used. Each reply now lists the steps it took under it, with how many items each touched and any that failed. A step the model only wrote out is taken out of the reply, and a reply that was nothing else says nothing was done and to pick a model that supports tools. A reply that fails partway still shows the steps it already took. Replies also show light markdown (bold, lists) instead of raw asterisks.
- **Set an item's density in the pantry sheet** ([#111](https://github.com/TraceApps/cooktrace/issues/111), thanks @Neliel999). A recipe's tsp, tbsp or cups of an item weighed in grams need its density to count toward the recipe's nutrition, and the only place to set it was a full-page editor nothing opened any more. The pantry sheet has a Density field (grams per cup) with Look It Up; a recipe that skips an ingredient for its density offers Set Density, which opens the item at that field; and an egg counted against grams is no longer told it needs a density. The old editor is gone; a link or bookmark to it opens the item's sheet.
- **NutriTrace's CookTrace search ignores accents** ([#109](https://github.com/TraceApps/cooktrace/issues/109), thanks @herver1971). The pantry search NutriTrace's Foods uses for CookTrace (`/api/v1/pantry?q=`) matched lowercase text only, so "vacio" didn't find "Vacío"; it now ignores accents and case like every other search here. A variant that already names its parent ("cafe molido" under "Café") no longer shows as "Café, cafe molido".
- **Ingredient suggestions and the Units filter ignore accents** (from [nutritrace#346](https://github.com/TraceApps/nutritrace/issues/346), thanks @herver1971). Typing "jalapeno" in a recipe's ingredient name didn't offer your "Jalapeño", and Manage > Units didn't find a unit named with an accent unless you typed it. Both ignore accents now, like the other search boxes. English names match as before.
- **Back leaves the Android app instead of walking through every tab** ([#99](https://github.com/TraceApps/cooktrace/issues/99), thanks @sreich). Each tab you opened was added to the back history, so back went through all of them before the app offered to exit. Now back goes one step inside a tab (from a recipe to the list), from any other tab to Recipes, and from Recipes it offers to exit; pages left open in a tab you switched away from no longer come back. The installed web app works the same way, except that it closes from Recipes without asking; a browser tab keeps the browser's usual history.
- **Paprika exports can be picked in the Android app** ([#98](https://github.com/TraceApps/cooktrace/issues/98), thanks @sreich). The file picker in Settings > Import from Another App and in Import from JSON/HTML greyed out `.paprikarecipes` and `.paprikarecipe` files. It now shows every file, and one CookTrace can't import gets a message saying what to pick.
- **A single-recipe Paprika export (`.paprikarecipe`) imports.** On the web it made an empty recipe called "Pasted recipe", and in the Android app it failed. It now imports, with its photo, rating and notes, and a file that isn't one gets a message instead.

### Security

- **Adding a recipe to the shopping list checks you can open it** ([#110](https://github.com/TraceApps/cooktrace/issues/110), thanks @carfeii). On a server with accounts, any signed-in user could copy the ingredients of another account's private recipe into their own list by its number. Fixed since 1.5.0-dev01; advisory GHSA-xfcj-w586-mg45.
- **What a recipe's sharing allows holds everywhere** (an access audit after #110). A cookbook shows a recipe in full only to someone who can open it, its owner included: one whose share ended, or one a Sous Chef added that only they can open, shows locked, with a button to take it out. A planned cook no longer copies a recipe into the shopping list once it isn't shared with you. And owning a recipe no longer lets you change or remove someone else's cook of it; the recipe's cook history offers Edit and Delete on your own cooks only.
- **hono** 4.13.18 on the server closes [GHSA-4m76-xfj5-7975](https://github.com/advisories/GHSA-4m76-xfj5-7975), [GHSA-h7mg-cq63-vhpq](https://github.com/advisories/GHSA-h7mg-cq63-vhpq), [GHSA-3gg2-335m-rxc6](https://github.com/advisories/GHSA-3gg2-335m-rxc6), [GHSA-46wx-v44x-9hh2](https://github.com/advisories/GHSA-46wx-v44x-9hh2) and [GHSA-4h7h-rv7c-7m2v](https://github.com/advisories/GHSA-4h7h-rv7c-7m2v). Only the MCP server uses it.
- **Server dependencies updated** (body-parser, multer, undici, zod and others): `npm audit` reports 0 vulnerabilities for the server.

---

## [1.5.0-dev02] - 2026-11-13 (pre-release)

Second dev pre-release of the 1.5.0 minor. Two-step sign-in, a watch that works with the phone in Local mode, custom nutrients and Per 100 g on the Nutrition Facts box, Paprika imports with their photos, and a server that no longer crashes when a site closes the connection early.

**Heads-up before installing:** running from source instead of Docker needs Node 24, plus Python 3, make and a C++ compiler for the server's `npm install`. Changing `TOKEN_ENC_KEY` (or `JWT_SECRET` when it isn't set) now means entering the keys and passwords saved in Settings again.

### Added

- **Two-step sign-in** (from [nutritrace#222](https://github.com/TraceApps/nutritrace/issues/222), thanks @fatman00). Settings > Profile > Two-Step Sign-In asks for a code from an authenticator app after your password, with ten recovery codes. Admins can require it, reset it from Settings > Users, and the owner can reset one account with `RECOVERY_TOKEN` or `npm run reset-2fa`. [Two-step sign-in](https://traceapps.github.io/docs/auth/two-step/)
- **The watch works with the phone in Local mode** (from [lifttrace#156](https://github.com/TraceApps/lifttrace/issues/156), thanks @wretchedxx). With no server, the watch reads the shopping list and the recipes you're cooking from the phone and logs there; what it couldn't send waits until it can. Both the phone and the watch need this release. [Local mode](https://traceapps.github.io/docs/cooktrace/wear/#local-mode)
- **Custom nutrients**, the same as in NutriTrace: Settings > Nutrition > Add custom nutrient, for anything not on a label, such as Omega-3.
- **More label nutrients** (from [nutritrace#281](https://github.com/TraceApps/nutritrace/issues/281)): starch, selenium, copper, manganese, choline, iodine and pantothenic acid (B5), in Nutrition Facts order, filled in by Open Food Facts and USDA.
- **Per 100 g on the Nutrition Facts box** (from [nutritrace#297](https://github.com/TraceApps/nutritrace/issues/297)): Settings > Nutrition > Right Column swaps % Daily Value for the amount in 100 g (100 ml for drinks).
- **The Android app connects over plain HTTP to a server on your own network** (from [nutritrace#194](https://github.com/TraceApps/nutritrace/issues/194)) after a warning you accept once per server. Only private, Tailscale and local addresses qualify. [Guide](https://traceapps.github.io/docs/getting-started/lan-http/#the-android-apps)
- **App icon shortcuts** (from [nutritrace#278](https://github.com/TraceApps/nutritrace/issues/278)): long-press the icon for Shopping List, or Scan to Pantry.
- **Paste a picture into Trace** (from [nutritrace#304](https://github.com/TraceApps/nutritrace/pull/304), thanks @librarian), like the image button.
- **AI agents can plan your meals and delete recipes over MCP** ([#89](https://github.com/TraceApps/cooktrace/issues/89), thanks @ivanfor for the idea): `plan_cook`, `update_plan` and `delete_recipe`. [MCP](https://traceapps.github.io/docs/cooktrace/mcp/)
- **Ukrainian in Open Food Facts search** (from [nutritrace#320](https://github.com/TraceApps/nutritrace/issues/320), thanks @dimagre), as a Search Language and Ukraine as a country.

### Changed

- **API tokens for every user** (from [nutritrace#245](https://github.com/TraceApps/nutritrace/pull/245)): anyone signed in manages their own in Settings > API Tokens, now under Integrations. Webhooks stay admin-only.
- **Servings on a plan are optional.** Planning a cook, Build My Week and Trace set none unless you say how many, and the shopping list buys the recipe as written. **Set Servings** in Plan a Cook or Edit Plan scales it. Plans that already have servings keep them.

### Fixed

- **Importing a recipe from a large page no longer restarts the server** ([#96](https://github.com/TraceApps/cooktrace/issues/96), thanks @devoid1). The same crash could come from any site the server calls; it now fetches with undici 8.12.4, which has the fix.
- **Paprika imports bring their photos, ratings and nutrition** ([#97](https://github.com/TraceApps/cooktrace/pull/97), thanks @sreich), and a "[copy]" of a recipe imports too.
- **If a Recipe Already Exists works in the bulk import.** Replace updates your recipe as an edit, keeping its cooks, plans, versions and favorite, and the cook history toggle is followed.
- **Import from Another App works in the Android app without a server**, pictures included.
- **Notes keep their line breaks** when they came from an import, an AI agent or the API.
- **Recipes made by an AI agent show their ingredients everywhere** ([#94](https://github.com/TraceApps/cooktrace/issues/94), thanks @ivanfor): in NutriTrace, the Android app, the shopping list and Settings > Units.
- **A recipe without servings stays that way** ([#95](https://github.com/TraceApps/cooktrace/issues/95), thanks @bkaufx and @sreich) instead of turning into 2 on the next save, and NutriTrace reads it as 1 serving.
- **NutriTrace shows the right values for each ingredient of a CookTrace recipe** ([nutritrace#296](https://github.com/TraceApps/nutritrace/issues/296)), scaled to the amount the recipe uses.
- **Restoring a backup from 1.4 brings back the whole cook diary**, and the Android app drops what a restore took away. API tokens and webhooks are in the backup now; a webhook restored on a server with another `TOKEN_ENC_KEY` has to be made again.
- **Sync keeps the newer edit of each field**, as in every Trace app, and an edit made before something was deleted elsewhere no longer brings it back.
- **The Android app keeps up with changes made elsewhere**: settings apply at the next sync, an open editor fills in fields you haven't touched, open pages show what a sync changed, and Clear All Settings on the web resets the phone too.
- **A server that stops answering counts as no connection within seconds**, so the installed web app opens and saves offline instead of waiting for minutes.
- **CookTrace installs and updates behind a sign-in proxy** (found with [notetrace#37](https://github.com/TraceApps/notetrace/pull/37), thanks @harikiran-lab) such as VoidAuth, Authelia or Authentik.
- **The Search Language setting changes Pantry search results** (from [nutritrace#320](https://github.com/TraceApps/nutritrace/issues/320)), and names only in English still show up.
- **The app follows your browser's language until you pick one** (from [nutritrace#323](https://github.com/TraceApps/nutritrace/issues/323), thanks @stupleb).
- **Settings > Email can be edited again once the SMTP variables are removed** (from [nutritrace#324](https://github.com/TraceApps/nutritrace/pull/324), thanks @stupleb). The lock follows `SMTP_HOST` on every start.
- **Share to OFF works with your own Open Food Facts account** (the same bug as [nutritrace#284](https://github.com/TraceApps/nutritrace/issues/284)), asks for it when none is set, and sends the photo too.
- **Pantry items added from USDA keep USDA's values** (the same bug as [nutritrace#290](https://github.com/TraceApps/nutritrace/issues/290)): every value is per 100 g, not per serving. Edit an item and tap **Refresh from USDA** to fix one you already have.
- **Newer USDA Foundation foods have their calories** (found with [nutritrace#314](https://github.com/TraceApps/nutritrace/issues/314)).
- **Trace no longer shows a blank answer** (found with [nutritrace#286](https://github.com/TraceApps/nutritrace/issues/286), thanks @jsapede), and **stops when a model keeps repeating the same lookup** (found with [nutritrace#287](https://github.com/TraceApps/nutritrace/issues/287), thanks @jsapede).
- **Settings > Trace names each model**, such as Claude Haiku 5.5 (fast, cheapest), instead of by its ID.
- **Uploading an Android app's data to a server no longer sends a `meal.cooked` webhook for each cook.**
- **A pushed change with no time of its own no longer brings back something deleted** through `POST /api/sync/push`.
- **Choosing Light or Dark sticks when your system switches themes.**
- **The app's icon on an iPhone home screen fills its square.** Remove it and add it again to get the new one.
- **A suggestion list that opens above its field stays against it as you type.**
- **Locked Out? says what disabling user management deletes.**
- **The connection banner in Settings follows your language.**

### Security

- **Tokens, keys and passwords saved in Settings are stored encrypted** ([#92](https://github.com/TraceApps/cooktrace/issues/92), thanks @stupleb), and the NutriTrace link, ntfy and Gotify tokens never reach the browser. Changing `TOKEN_ENC_KEY` (or `JWT_SECRET` when it isn't set) means entering them again.
- **Changing your password signs out your other devices** (found with [nutritrace#222](https://github.com/TraceApps/nutritrace/issues/222)), and Settings > Profile has Sign Out Everywhere. API and MCP tokens keep working.
- **Linking a sign-in provider and creating an API token ask for your password first**, and your two-step code when that's on. New API tokens get an expiry (90 days unless you choose).
- **Older Android apps' single sign-on is said in the server log**, and `OIDC_APP_LINK_TOKEN=off` refuses it.
- **The server log no longer shows your USDA API key**, or any key, token or password in an address.
- **The Docker image runs on Node 24** (found with [nutritrace#302](https://github.com/TraceApps/nutritrace/issues/302), thanks @mahfuz-rahman007), with that release's security fixes.

---

## [1.5.0-dev01] - 2026-10-22 (pre-release)

First dev pre-release of the 1.5.0 minor. Recipe history, a Week view with a shopping list that follows the plan, your household and allergens on every recipe, cook timers that ring on a locked phone, and CookTrace in Spanish and French. Everything in [v1.4.1](https://github.com/TraceApps/cooktrace/releases/tag/v1.4.1) is included.

### Added

- **Recipe history** ([#54](https://github.com/TraceApps/cooktrace/issues/54), thanks @DefectiveConsole for the request and for finding seven ways it could lose a version). Every change to a recipe keeps a version, and each cook records the one you made, so an old diary entry opens the recipe as it was. Compare, name and restore versions, each with when you cooked it and how you rated it.
- **A Week view in the Cook Diary**: what you cooked and what's planned, a servings stepper on each plan, Plan a Cook on free days, and a summary that builds or updates the week's shopping list in one tap.
- **Plan a cook for any day of a week**: those plans wait in a tray until you pick a day, and the week's list includes them.
- **Move and edit planned cooks, and the shopping list follows** ([#81](https://github.com/TraceApps/cooktrace/issues/81), thanks @walshy828). Move to Another Day and Edit Plan in a plan's menu, or drag it to another day with a mouse. A list that holds a plan's items follows when you edit, delete or cook it, without bringing back what you bought or deleted.
- **Plan a cook from the recipe** ([#61](https://github.com/TraceApps/cooktrace/issues/61), thanks @Orevin): a Plan button next to I Cooked This, the next plan shown under it, and I Cooked This on a planned day marks that plan cooked.
- **Build My Week**: pick how many dinners and what to favor, and get recipes ranked by your pantry, what they use up and when you last made them, with a Swap for each.
- **Uses Up, in the Week view**: what's about to expire, which plan uses it, and the recipes that would use the rest.
- **Your household, and allergens on every recipe.** Settings > Household lists who you cook for, with allergies, diets, dislikes and the days they're home. Warnings name who they're for, Safe for Everyone filters the recipe list, and Build My Week leaves out what someone home that day can't eat.
- **Cook timers that ring when you've walked away** ([#77](https://github.com/TraceApps/cooktrace/issues/77), thanks @belqit). In the Android app the phone rings a timer itself, locked or closed, with +1 Min and Stop in the notification shade. Cook Mode and each step have a Timer for any length, and a step's times become timers in seven languages.
- **All of CookTrace in Spanish**, every screen and message.
- **French** ([#78](https://github.com/TraceApps/cooktrace/pull/78), thanks @lionep), about 40% so far; the rest is open on [Weblate](https://hosted.weblate.org/projects/cooktrace/app/fr/).
- **Right-to-left writing** (from [notetrace#21](https://github.com/TraceApps/notetrace/issues/21), thanks @mmBesar): Arabic, Hebrew and mixed lines read the right way in recipes, lists, the diary, share cards and Trace.
- **Tap a shopping list item to see it in full**: how much, what the pantry has, which planned cooks need it, and a note that shows on the list.
- **See which recipes use a pantry item**, and **change its stock right in its sheet** ([#60](https://github.com/TraceApps/cooktrace/issues/60), thanks @herver1971).
- **Trace can plan with servings, or for any day of a week.**
- **AI agents can edit a recipe over MCP**, set its nutrition and photo, and import from a link ([#74](https://github.com/TraceApps/cooktrace/issues/74), thanks @Stasky745, and [#79](https://github.com/TraceApps/cooktrace/pull/79)). Every edit can be undone from the recipe's History. [MCP](https://traceapps.github.io/docs/cooktrace/mcp/)
- **The watch app updates itself to the phone's release**, quietly, while it's on its charger.
- **Shared recipe links show a preview in chat apps**: name, a line about it, and its photo.

### Changed

- **Amounts in a recipe's steps follow the servings**, tinted so you can see which. Times, temperatures, pan sizes and per-piece amounts stay as written.
- **Plan a Cook asks for servings**, and the shopping list scales to them.
- **The week's plan on the shopping list is scaled and added up**: the same ingredient from several recipes is one item, building again updates instead of doubling, and checked-off items aren't added back.
- **Adding a recipe to the shopping list adds to an item that's already there** instead of making a second one.
- **Amounts on the shopping list read the way a cook writes them** (3/8 cup, 8 tomatoes, not 7.5), and the quantity fields take fractions.
- **A pantry item opens in its sheet everywhere**; the old full-page view is gone.
- **The Month calendar starts the week on your locale's first day.**
- **Trace's model lists are current**: Claude Haiku 5.5 and Gemini 3.8 Flash are the defaults, newer Claude, GPT and Gemini models are added, and Gemini 2.5 leaves the list. A model you chose keeps working; shut-down Gemini models switch to the default. [Models](https://traceapps.github.io/docs/trace/models/)
- **Scheduled backups run at the time you picked, in your time zone, and are named in it.**

### Fixed

- **A server that can't be reached shows the sign-in page** with Retry, instead of opening CookTrace with no one signed in.
- **The Android app signs in with Single Sign-On from Settings too**, and says when a sign-in proxy is in the way ([notetrace#36](https://github.com/TraceApps/notetrace/issues/36), thanks @harikiran-lab).
- **Signing in with SSO finishes on phones with an older Android System WebView.**
- **The Android app says when a server isn't set up yet**, and `/api/health` answers before setup with `setup_required: true`.
- **A fresh install's welcome screen no longer shows a "Setup required" error.**
- **Trace goes through your whole recipe library** ([notetrace#34](https://github.com/TraceApps/notetrace/issues/34), thanks @harikiran-lab) instead of stopping with "Too many tool call rounds". MCP's list tools page with `offset` and say the `total`.
- **Trace's replies are no longer cut off at 4,096 tokens**, and a reply that stops short says so ([notetrace#23](https://github.com/TraceApps/notetrace/issues/23), thanks @harikiran-lab).
- **Trace answers with models that can't use tools** ([nutritrace#259](https://github.com/TraceApps/nutritrace/issues/259), thanks @jsapede), and says what they can't do.
- **Trace works with Gemini when a tool answers with a list** ([lifttrace#147](https://github.com/TraceApps/lifttrace/issues/147), thanks @wretchedxx).
- **Trace connects the first time its settings are filled in**, with Test Connection on its own row ([notetrace#18](https://github.com/TraceApps/notetrace/issues/18)).
- **OpenAI Compatible accepts a Base URL with or without `/v1`**, and works without an API key (Ollama, LM Studio).
- **Trace and smart recipe import work when the server turns Trace on** (`AI_ENABLED`).
- **When Trace gets no answer from your provider, it says what to check** instead of "Failed to fetch". [When Trace gets no answer](https://traceapps.github.io/docs/trace/local-llm/#when-trace-gets-no-answer)
- **Messages show on phones while Trace is open**, and long ones wrap.
- **Today is your local day everywhere**: a cook with no date, the heatmap, Shop From Plan's default range, cook streaks east of UTC, a recipe's Last Cooked west of UTC, and "Today" instead of "21 Hours Ago".
- **Editing a cook from the recipe saves its rating and meal.**
- **A planned cook moved to another week is counted once on the shopping list.**
- **Fractional amounts reach the shopping list**: "1/2", "1 1/2" and "½" were dropped, and "4-5" counts as 5.
- **Ingredient lines import cleanly** ([#57](https://github.com/TraceApps/cooktrace/discussions/57), thanks @tmzhuang): "4 - 5 roma tomatoes" is one amount, and sizes and prep go to the note.
- **An ingredient links to the pantry item it names, plural or not**, and importing a recipe in the Android app links its ingredients and adds new items out of stock.
- **Recipes exported from Mealime import with their photo, notes and original link.**
- **Plan a Cook on a recipe card opens the planner with that recipe picked.**
- **A printed recipe keeps the times in its steps.**
- **The Android app shows how many of a recipe's ingredients you have** on cards and in cookbooks.
- **Uploaded pantry photos and cookbook covers show in the Android app**, and on the web under a subpath (found with [lifttrace#141](https://github.com/TraceApps/lifttrace/issues/141), thanks @rgpag1).
- **The Android app syncs half as often and does less when nothing changed** (one 30-second sync while it's on screen), a picture that failed to download is retried, and a shopping list built on the phone reaches the server in one sync.
- **A unit turned off in the Android app stays off.**
- **A timer or cook changed on the watch is no longer undone by the phone.**
- **Turning update checks on or off in the browser reaches the server.**
- **Turning on user accounts keeps the admin's email, and your Profile saves without the browser's storage** (found with [nutritrace#269](https://github.com/TraceApps/nutritrace/issues/269), thanks @jsapede).
- **The recipe sort menu, date pickers and scrollbars follow the theme on Safari.**
- **`INSECURE_COOKIES` is explained the same way everywhere**, and the sign-in screen's "How to fix it" opens the right part of the reverse proxy guide.

### Security

- **Other sites can no longer show CookTrace inside a frame.** If you show it in a dashboard (Homarr, Organizr, Home Assistant), set `FRAME_ANCESTORS` to the dashboard's address, for example `FRAME_ANCESTORS=https://home.example.com`.
- **Pages on lookalike addresses can no longer read or change your account.** Only the Android app's own addresses and `PUBLIC_URL` are allowed, compared exactly.
- **Web pages on other sites can no longer make changes through your browser on a server without accounts** (single-user mode). If your reverse proxy doesn't pass the address you open, set `PUBLIC_URL`.

---

## [1.4.2] - 2027-01-01

Security release, with the fixes that matter most from the 1.5.0 development builds. Update as soon as you can.

> **Upgrade note.** If your server runs without `JWT_SECRET`, or with the value from the examples, everyone signs in once more after the update, and the Android app and the watch sign in again too. A server with its own long random `JWT_SECRET` keeps its sessions. If your server was reachable from the internet with a public secret, look over the accounts in Settings, Users after updating.

### Security

- **Sessions are no longer signed with a public value.** A server started without `JWT_SECRET`, or with the example value from the README, signed its sessions with a value anyone can read in the source, so anyone who could reach the server could sign themselves in as any account, an admin included. CookTrace now makes its own secret the first time it starts, keeps it in `session-secret.key` next to the database, and treats every value from the examples as not set. Keys and tokens saved in Settings that the public value locked are locked again with the server's own. Reported by @furkan-arslan-sec.
- **Another account's recipe can no longer be added to your shopping list.** On a server with accounts, Add to Shopping List took any recipe's number and copied its ingredients, also for a recipe you couldn't open. It now answers only for recipes that are yours or shared with you ([#110](https://github.com/TraceApps/cooktrace/issues/110), reported by @carfeii).
- **An address can no longer carry markup into the invite and reset pages.** The address or username shown there is plain text now.
- **An email an account set itself no longer links single sign-on.** With "link by verified email" on, an account could put someone else's address in its Profile and receive that person's first single sign-on. An address changed in Profile, or one the identity provider didn't vouch for, now links nothing: the person links the provider themselves in Profile, Linked Accounts.
- **Invitations end with the admin who made them, and reset links end when the password changes.** An invitation made by an admin who was later removed or made a regular user no longer works, a password changed any other way ends the reset links already sent, and with password sign-in turned off a reset link no longer signs anyone in.
- **A `RECOVERY_TOKEN` copied from the examples recovers nothing.** It counts as not set.
- **Dependency updates.** Non-breaking updates to the packages with open advisories. `npm audit` reports 0 for what the app itself uses. Still open: the HTML parser packages under `cheerio` on the server (`css-what`, `domutils`, `parse5`) and build-only tools (`glob`, `minimatch`, `tar`), whose fixes need larger upgrades than a patch release can take.

---

## [1.4.1] - 2026-10-22

Patch release. Android sync that keeps your edits, earlier versions of a recipe when two devices disagree, imports from Tandoor and Paprika that work, single sign-on fixes, share links that open for everyone, and a round of security fixes (two rated critical).

> **Upgrade note.** Importing a recipe from an address on your own network (a LAN Mealie, say) is now for admins only; set `ALLOW_PRIVATE_RECIPE_URLS=1` to open it to every account. An AI address an account sets for smart import can't point inside your network unless `ALLOW_PRIVATE_AI_URLS=1`. Password reset, invite and sharing emails build their links from `PUBLIC_URL`, so set it to the address people open. Update the Android app too: the sync fixes are in the app as well as the server.

### Added

- **Earlier versions of a recipe.** When edits from two devices change the same part of a recipe, the newer one stays, and the recipe page says so and lists the other, with what differs and a preview. Restore puts it back, and a restore can be undone. A kitchen member sees the versions that were their own edits.
- **Imports say what they skipped** ([#72](https://github.com/TraceApps/cooktrace/issues/72), thanks @joeShuff). A bulk import reads "Imported 119 of 121 Recipes" and lists each recipe skipped as a duplicate, linked to the one you have.

### Changed

- **A sync keeps the newer edit, field by field.** An edit made offline in the Android app or the browser no longer overwrites a newer change from another device, even when a phone's clock is off. Changes to different fields are both kept, an amount and its unit stay together, and an item deleted on one device stays deleted. Older versions of the app sync as before.
- **Shared recipe links are a plain address** (`/r/...`) instead of a `#/` one, so they open for people without an account. Links copied before this still open.
- **Sheets work from the keyboard**: focus moves into a sheet and stays there, Escape closes it, and focus goes back where it was.
- **Trace's attach button offers Camera or Gallery on phones and in the Android app.** On a computer it opens the file picker.

### Fixed

- **A Tandoor export imports** ([#72](https://github.com/TraceApps/cooktrace/issues/72), thanks @joeShuff), each recipe with its picture. Every Tandoor export failed with "No JSON files found".
- **Importing a recipe you already have opens it**, from a link, pasted text, a file or a Paprika archive, instead of an empty page or counting it as imported.
- **Smart cookbooks show their recipes** ([#76](https://github.com/TraceApps/cooktrace/issues/76), thanks @herver1971): the right count instead of "0 recipes", their recipes in the Android app, and the right ones when filtered by category, on the phone and the server. Renaming one in the Android app no longer empties it, and a plain cookbook no longer counts deleted recipes.
- **The Android app syncs everything it creates, edits and deletes**: categories, custom units, Trace chat, recipes added to or taken out of a cookbook, and the right category and pantry links for recipes and pantry items. An edit made offline reaches your other devices, a recipe made on the phone is made once, and photos go up as files instead of inside the rows.
- **The Android app after signing in or connecting**: no blank screen after signing in on the setup screen, the recipe list, pantry, shopping list and diary fill in after the first sync, Upload matches the categories an account already has, and Disconnect keeps your settings.
- **Cookbook covers change in the Android app** and are kept for offline use.
- **Single sign-on**: an email that already has an account no longer gets a second, empty one when the provider doesn't mark it verified (Authentik's default since 2025.10); Authelia 4.39 and later work out of the box; the callback works at `/api/oidc/callback` and without a provider number; and `OIDC_ENABLE_EMAIL_PASSWORD_LOGIN` works for providers added in Settings.
- **Signing in on a plain-HTTP address says what's wrong** instead of looping back to the sign-in page, and links to the fix (`INSECURE_COOKIES=1`).
- **The app no longer loads behind the sign-in screen**, and your custom and hidden units load after signing in without a reload.
- **Share links from the Android app point at your server**, subpath included.
- **The installed app works when CookTrace is served from a subpath** (`BASE_URL`). Thanks @kgenerozov for the fix in LiftTrace and NutriTrace.
- **Trace with OpenAI-compatible servers**: endpoints that stream unless told not to work ([nutritrace#258](https://github.com/TraceApps/nutritrace/issues/258), thanks @jsapede), smart import works with one set on the server or without an API key (Ollama), and Trace set up through environment variables shows as set up in the Android app.
- **Trace shows your newest messages when you open it**, not the oldest 100.
- **Reordering recipe or pantry categories on the web keeps the new order**, and the Recipes, Shared and Cookbooks switch highlights the tab you're on.

### Security

- **Another account signing in on the same phone never sees or sends the last one's data.** Signing back in keeps everything, another account starts from its own data, and you're asked before unsent changes are discarded. The server also takes the session the app sends over an older sign-in cookie.
- **A link can only point at your own pantry items, recipes, categories and cookbooks**, from the web or the Android app.
- **The Android app's SSO sign-in no longer passes the session token through the `cooktrace://` link**, which another app could intercept; it carries a single-use code only the app that started the sign-in can redeem.
- **A password reset link can no longer be pointed at someone else's site**, and names in emails can't carry markup.
- **Recipe import and smart import can't be used to read services on your own network** (see the upgrade note), and push notifications and the NutriTrace link never reach cloud-metadata addresses.
- **The recipe share card can't run script or leak a private recipe**, the image proxy passes images only, and shared recipe pages are kept out of search engines.
- **Share links and uploaded file names come from a secure random source**, and a removed share link stays removed.
- **@capacitor/android** and **@capacitor/core** bumped to 8.5.3, closes [GHSA-rvm3-566m-v7fv](https://github.com/advisories/GHSA-rvm3-566m-v7fv) (critical: a crafted link to the app's own address could load any page as the app). CookTrace was exposed through recipe source and video links; no longer possible.
- **proxy-addr** bumped 2.0.7 to 2.0.8, closes [GHSA-jqcg-44mw-7w3h](https://github.com/advisories/GHSA-jqcg-44mw-7w3h) (critical). CookTrace never sets a trusted proxy, so it wasn't exposed.
- **@modelcontextprotocol/sdk** bumped 1.30.0 to 1.32.1, closes [GHSA-6qxp-vccf-f47h](https://github.com/advisories/GHSA-6qxp-vccf-f47h) (high), [GHSA-22jm-h49p-29qw](https://github.com/advisories/GHSA-22jm-h49p-29qw) (high) and [GHSA-6prh-2h8m-c8cw](https://github.com/advisories/GHSA-6prh-2h8m-c8cw) (moderate). CookTrace doesn't use the affected parts.
- **source-map-js** bumped 1.2.1 to 1.2.2, closes [GHSA-68fv-2mgg-jv7q](https://github.com/advisories/GHSA-68fv-2mgg-jv7q) (high). Build tooling only.
- **vite** bumped 7.3.6 to 7.3.7, closes [GHSA-587h-7wmj-h5pm](https://github.com/advisories/GHSA-587h-7wmj-h5pm) (high), [GHSA-698v-4r3x-3vcv](https://github.com/advisories/GHSA-698v-4r3x-3vcv) and [GHSA-r825-w8mm-5pxw](https://github.com/advisories/GHSA-r825-w8mm-5pxw). Only the development server (`npm run dev`) was affected; the app and server people install never include it.
- **hono** bumped 4.13.7 to 4.13.13 on the server (through the MCP library), closes [GHSA-5r4p-p66f-jhc7](https://github.com/advisories/GHSA-5r4p-p66f-jhc7) (moderate). CookTrace never uses the affected `serveStatic`, so it wasn't exposed.
- `npm audit` reports 0 vulnerabilities for the app and the server.

---

## [1.4.1-dev03] - 2026-10-09 (pre-release)

Security fixes (two rated critical), Android sync that no longer loses edits, and smart cookbooks that show their recipes.

### Added

- **Earlier versions of a recipe.** When edits from two devices change the same part of a recipe, the newer one stays, and the recipe page says so and lists the other, with what differs and a preview. Restore puts it back, and a restore can be undone. A kitchen member sees the versions that were their own edits.

### Changed

- **A sync keeps the newer edit, field by field.** An edit made offline in the Android app or in the browser no longer overwrites a newer change made on another device, even when a phone's clock is off. Changes to different fields are both kept (an item checked off on the phone and renamed on the web keeps both), an amount and its unit stay together, and an item deleted on one device stays deleted. Older versions of the app sync as before.
- **Sheets work from the keyboard.** Focus moves into a sheet when it opens and stays there, Escape closes it, and focus goes back where it was.
- **Trace's attach button offers Camera or Gallery on phones and in the Android app**, the same as the other Trace apps. On a computer it opens the file picker.

### Fixed

- **Smart cookbooks show how many recipes they hold** ([#76](https://github.com/TraceApps/cooktrace/issues/76), thanks @herver1971). Every smart cookbook said "0 recipes", and a plain cookbook still counted recipes you had deleted.
- **Smart cookbooks open with their recipes in the Android app** ([#76](https://github.com/TraceApps/cooktrace/issues/76)). They opened empty, and renaming one there turned it into an empty plain cookbook.
- **Smart cookbooks filtered by category show the right recipes on the phone and the server**, whichever one they were made on.
- **The Android app syncs what it creates, edits and deletes.** A recipe or pantry item could land in the wrong category on the server, and categories, custom units and Trace chat made on the phone never reached it.
- **Deletes sync both ways in the Android app**: categories, custom units, Trace chat, and recipes taken out of a cookbook. A recipe added to a cookbook on the phone no longer drops off at the next sync.
- **An edit made offline reaches your other devices.** One that synced after another device's last sync was skipped there; after this update every device catches up once.
- **A recipe made on the phone is made once.** Two syncs starting at once could make it twice on the server and three times on the phone.
- **A recipe's ingredients made or edited in the Android app link the right pantry items on the server**, and a recipe from the web links the right ones on the phone.
- **Photos synced from the Android app are stored as files on the server.** They were kept inside the recipe, pantry item, cookbook or diary entry, so every list carried them and share cards couldn't show them. Photos already stored that way become files when the server starts.
- **The recipe list fills in after the first sync** instead of saying "No Recipes Yet" until you leave the page. The pantry, shopping list and cook diary refresh the same way.
- **Upload from the phone to a server matches categories the account already has** instead of making a second copy of each.
- **The Android app no longer opens on a blank screen after signing in on the setup screen.**
- **Disconnect keeps your settings on the phone** and no longer shows the welcome screen.
- **Changing a cookbook's cover in the Android app works**, and covers are kept for offline use.
- **Reordering recipe or pantry categories on the web keeps the new order.**
- **The Recipes, Shared and Cookbooks switch highlights the tab you're on.**
- **The installed app works when CookTrace is served from a subpath** (`BASE_URL`). Every visit after the first sent the app's requests to the site root. Thanks @kgenerozov for the fix in LiftTrace and NutriTrace.
- **Trace works with OpenAI-compatible endpoints that stream unless told not to** ([nutritrace#258](https://github.com/TraceApps/nutritrace/issues/258), reported by @jsapede). Chat and smart recipe import failed with "Unexpected non-whitespace character after JSON".
- **Smart recipe import works with an OpenAI-compatible endpoint set on the server, or one without an API key** (such as Ollama). It failed with "Unknown AI provider" or counted as not set up.
- **Trace shows your newest messages when you open it.** It loaded the oldest 100, so a longer chat never showed its latest messages.

### Security

- **Another account signing in on the same phone never sees or sends the last one's data.** Signing back in to the same account keeps everything, another account starts from its own data, and you're asked before unsent changes from the last account are discarded.
- **The server takes the session the app sends over an older sign-in cookie.** On Android, a cookie from an earlier account could be answered as that account.
- **A link can only point at your own pantry items, recipes, categories and cookbooks**, from the web or the Android app. One could point at another account's row, showing its name and aisle or adding your recipes to their cookbook.
- **The recipe share card can't run script or leak a private recipe.** It escapes what it shows, isn't cached, blocks script, and follows the recipe's own sharing.
- **A password reset link can no longer be pointed at someone else's site.** It took its address from the request, so a forged host could receive another person's reset token. Reset, invite and sharing emails now use `PUBLIC_URL`, or an address an admin uses, and keep the `BASE_URL` subpath.
- **Names in emails can no longer carry markup.** Everything an email shows is escaped.
- **Accounts can't use recipe import to read services on your own network.** Only an admin can import from your network; `ALLOW_PRIVATE_RECIPE_URLS=1` opens it to every account.
- **An AI address an account sets is checked before smart import uses it.** Other accounts can't point it inside your network unless `ALLOW_PRIVATE_AI_URLS=1`.
- **Push notifications and the NutriTrace link never reach cloud-metadata addresses** and follow a redirect only on the same server; the open `/api/proxy` checks every redirect.
- **The image proxy passes images only**, and images can't act as a page.
- **@capacitor/android** and **@capacitor/core** bumped to 8.5.3, closes [GHSA-rvm3-566m-v7fv](https://github.com/advisories/GHSA-rvm3-566m-v7fv) (critical: a crafted link to the app's own address could load any page as the app, with its sign-in and access to the phone). CookTrace was exposed through recipe source and video links; no longer possible.
- **proxy-addr** bumped 2.0.7 to 2.0.8, closes [GHSA-jqcg-44mw-7w3h](https://github.com/advisories/GHSA-jqcg-44mw-7w3h) (critical). CookTrace never sets a trusted proxy, so it wasn't exposed.
- **@modelcontextprotocol/sdk** bumped 1.30.0 to 1.32.1, closes [GHSA-6qxp-vccf-f47h](https://github.com/advisories/GHSA-6qxp-vccf-f47h) (high). CookTrace doesn't use the affected OAuth client.
- **source-map-js** bumped 1.2.1 to 1.2.2, closes [GHSA-68fv-2mgg-jv7q](https://github.com/advisories/GHSA-68fv-2mgg-jv7q) (high). Build tooling only.

---

## [1.4.1-dev02] - 2026-10-04 (pre-release)

Imports now say what they skipped, and importing a recipe you already have opens it.

### Fixed

- **Imports say what they skipped** ([#72](https://github.com/TraceApps/cooktrace/issues/72), thanks @joeShuff). After a bulk import, the summary reads "Imported 119 of 121 Recipes" and lists each recipe skipped as a duplicate, linked to the one you already have, apart from any that failed.
- **Importing a recipe you already have opens it.** Importing it again from a link, pasted text or a file showed a "no cooking steps" warning and opened an empty page. It now says the recipe already exists and opens yours.
- **A Paprika archive no longer counts recipes you already have as imported.**

---

## [1.4.1-dev01] - 2026-10-03 (pre-release)

A hotfix: Tandoor exports import again, single sign-on fixes, and share links that open for everyone.

### Fixed

- **A Tandoor export imports** ([#72](https://github.com/TraceApps/cooktrace/issues/72), thanks @joeShuff). Tandoor packs each recipe in its own zip inside the export, which the importer never opened, so every Tandoor export failed with "No JSON files found". Each recipe now comes in with its own picture.
- **Signing in through SSO with an email that already has an account no longer creates a second account.** When the identity provider doesn't mark the email verified (Authentik's default since 2025.10), the sign-in is refused with a pointer to link the provider from your profile, instead of landing you in a new, empty account.
- **SSO works with Authelia 4.39 and later out of the box.** Email, username and groups are read from the provider's userinfo when the ID token leaves them out.
- **The SSO callback also works without the provider number, and at `/api/oidc/callback`**, the address older docs gave. Both used to end on a blank page.
- **`OIDC_ENABLE_EMAIL_PASSWORD_LOGIN` works for providers added in Settings.** It was ignored unless a provider was also defined through env vars.
- **Signing in on a plain-HTTP address says what's wrong instead of looping.** The sign-in cookie only works over HTTPS unless `INSECURE_COOKIES=1` is set, so signing in from an `http://` address dropped you back on the login page with no error. The sign-in and setup screens now explain it and link to the fix, the app no longer flashes before sending you back, and the server log says so too.
- **Shared recipe links open for people without an account.** On a server with accounts, the link showed the sign-in screen instead of the recipe. Links are now a plain address (`/r/...`) instead of a `#/` one; links copied before this still open.
- **Share links from the Android app point at your server.** They used the app's own internal address, which opened nothing for anyone else, and ignored a server set up under a subpath.
- **The app no longer loads behind the sign-in screen.** Opened signed out, it asked the server for your data and was refused before the sign-in screen replaced it. It now waits to learn who is signed in.
- **Trace set up through the server's environment variables shows as set up in the Android app.** The app asked without its sign-in, so the server refused and Trace looked unconfigured.
- **Your custom and hidden units load after signing in on the web** without a reload. Opened signed out, the app tried to load them before you signed in and then gave up.

### Security

- **The Android app's SSO sign-in no longer passes the session token through the `cooktrace://` link**, which another app could intercept. The link carries a single-use code that only the app that started the sign-in can redeem.
- **Share link tokens come from a secure random source.** They were made with `Math.random()`, which can be predicted from its own output.
- **A removed share link stays removed.** A phone still holding the old link could bring it back with its next edit to the recipe, and a device could set a link of its own choosing. The link is now only set by creating or removing it.
- **Shared recipe pages are kept out of search engines** and don't pass their address on to sites the recipe links to.
- **Uploaded files get unguessable names.** The random part of the name was made with `Math.random()`, which can be predicted from its own output.
- `npm audit` reports 0 vulnerabilities for the app and the server.

---

## [1.4.0] - 2026-10-02

CookTrace on your wrist, offline mode for a shop with no signal, kitchen roles for a shared household library, cooking more than one dish at once, preliminary foldable support, and Spanish.

### Added

- **CookTrace on your wrist.** A Wear OS app for watches on Wear OS 3 and up. Your shopping list by aisle, ticked off with a trolley in one hand, working with no signal. Press Cook on the phone and the recipe arrives as two checklists, ingredients and steps, and a step that says "simmer for 20 minutes" offers that timer. Several timers run at once and each buzzes on your wrist, "I cooked this" writes straight into your cook diary, and a tile and a watch face complication show what is left to buy or the timer running. Either device can tick something off and the other follows. [Wear OS](https://traceapps.github.io/docs/cooktrace/wear/).
- **Offline mode.** Built for a supermarket with no signal: the shopping list opens, and you can add, tick, edit, remove and clear. Recipes, cookbooks, the pantry and the diary read from what the app has already seen, pictures included, and the installed app opens with no connection at all. The pantry, the cook diary, your recipes and their notes, settings, your profile, and photos of what you cooked, a recipe or a pantry item can all change offline, and go up on their own when the connection returns, with an amber cloud on the menu button while anything is waiting. Importing, sharing, kitchens, editing a cookbook, Trace and anything admin need a connection and say so; a change your server refuses is set aside and named in plain words. [Cook and shop without a connection](https://traceapps.github.io/docs/cooktrace/features/#offline).
- **Kitchen roles, so a household can share one recipe library without sharing the keys to the server** ([#52](https://github.com/TraceApps/cooktrace/issues/52)). The Head Chef gives each member a role: a Sous Chef edits what is shared into the Kitchen, a Line Cook cooks from it. Deleting, sharing onward, visibility, category, rating and favorites stay with the recipe's owner. A Kitchen can also be handed to another member, the way out of the old "owner cannot leave" dead end. Thanks to @herver1971 for the idea and the first implementation in [#53](https://github.com/TraceApps/cooktrace/pull/53). [Kitchens](https://traceapps.github.io/docs/cooktrace/kitchens/).
- **Cook more than one thing at once.** Start a second recipe while the first is still going, and a slim bar shows what is on the go from anywhere in the app: one tap goes back to the dish, or picks from several. Timers change color as they run down, and one that goes off names the dish it belongs to.
- **Preliminary foldable support.** Half open like a book, the crease becomes a divider rather than something content sits across:
  - A recipe opens like a cookbook: the ingredients on the page left of the fold, the method on the right.
  - Settings puts its section list on one side and the section itself on the other.
  - Shopping deals its aisles into columns, and the pantry spotlight shows when there is room for it.
  - The cook diary keeps its toolbar under the header, and a year of cooking fits the width.
  - Manage splits its rail and its grid on the room available.
  - Dialogs, sheets, running timers and Trace keep off the crease, and a menu opened near it takes the roomier side.
  - In laptop posture Trace sits on the half lying flat, leaving the recipe readable on the half standing up.
  - Recipes, lists and photos still cross the fold freely, since an opened foldable is a bigger screen to read on.
  - The same two-column layouts appear on a tablet or any wide window, not only on a desktop-sized screen.
  - Diagnostics reports what the hinge is doing, so you can tell whether your phone reports one at all.
- **Spanish.** Pick it in Settings → Regional & Units, or it follows your browser or phone. Translated by @herver1971 on Weblate. Thank you!
- **Settings has a Support page**, next to About: Ko-fi and GitHub Sponsors, plus free ways to help (star the repo, report a bug, translate).

### Changed

- **Search ignores accents.** "oregano" finds "Orégano" and "cafe" finds "Café", in every search box, the REST API and the MCP tools, on names and brands alike. Text without accents matches exactly as before. Thanks to @herver1971 for the pantry fix in [#62](https://github.com/TraceApps/cooktrace/pull/62) that started it.
- **Update checks are off until you turn them on, and your server does the asking.** Every browser and phone used to ask GitHub directly every 4 hours. Setup now asks, and a fresh install contacts nothing on its own. Existing installs keep checking as before, and `UPDATE_CHECK=off` keeps them off for good. Reported on r/selfhosted.
- **Fonts are served by your own instance.** The app loaded its fonts from Google on every page load, so Google saw the address of everyone who opened it. Reported on r/selfhosted.
- **The in-app updater reuses an update it already downloaded.** Coming back to Updates goes straight to installing, and the button says Install. Older downloads are cleared so they stop piling up on the phone.
- **About links to the TraceApps family** instead of naming the other apps.
- **A connection problem says what kind it was.** The diagnostic log records a timeout, an address that would not resolve, a refused connection or a rejected certificate, and how long it waited, where all of them used to read "Failed to fetch".

### Fixed

- **The Docker image starts on virtual machines whose CPU cannot run the PDF reader** ([#59](https://github.com/TraceApps/cooktrace/issues/59), thanks @bajtekv). It stopped with "Illegal instruction" before the server came up. Only PDF import is affected on such a machine now, and it says so.
- **The check on a pantry item can be unticked again** ([#55](https://github.com/TraceApps/cooktrace/issues/55)). Ticking it, or restocking from the shopping list, puts 1 in On Hand, unticking sets 0, and the card, the button and the item's sheet agree. Thanks to @herver1971 for the report and the fix in [#56](https://github.com/TraceApps/cooktrace/pull/56).
- **A cookbook cover uploads from Manage, and so does a recipe video** ([#63](https://github.com/TraceApps/cooktrace/issues/63), thanks @herver1971). Both said "Upload failed" and saved nothing, so a smart cookbook could not get a cover at all.
- **The All search shows your own pantry.** With the All chip, or several sources pinned, the pantry part of the results was always empty. Your items appear badged as yours, and tapping one opens it.
- **The cook dashboard no longer disappears after one failed request** at launch; the heatmap shows on its own data and the stats are retried.
- **The shopping list's Add button fits on a phone** instead of running off the right edge.
- **A file of the wrong type, or over the size limit, is turned away with a clear message** instead of a server error. A file that is too large says what the limit is.
- **"A New Version Is Available" on the web says what it means, and Reload works.** A tab left open also notices a new version now.
- **The Trace button no longer covers sheets and dialogs** opened on top of it.
- **Settings on desktop:** pages line up with the section list beside them, and the list keeps its place when you open a section instead of scrolling back to Profile.

### Security

- **multer** bumped 2.3.0 to 2.4.0, closes [GHSA-3pph-fpjx-jg34](https://github.com/advisories/GHSA-3pph-fpjx-jg34) (moderate: an upload cut off at just the wrong moment could leave its file on disk). Both routes that write uploads to disk require signing in.
- **undici** bumped 6.28.0 to 6.29.0, and the copy cheerio uses 7.29.0 to 7.30.0, closes [GHSA-3wwx-pv8p-q78v](https://github.com/advisories/GHSA-3wwx-pv8p-q78v) (moderate: a WebSocket server could crash the process). CookTrace opens no WebSocket connections.
- **nodemailer** bumped 9.1.1 to 10.0.12, closes [GHSA-6vj9-mwq6-2f5v](https://github.com/advisories/GHSA-6vj9-mwq6-2f5v) (moderate: separate mail transports could share one TLS server name).
- **fast-uri** bumped 3.1.7 to 3.1.8, closes [GHSA-hrr3-gc8f-f4qj](https://github.com/advisories/GHSA-hrr3-gc8f-f4qj) (moderate: a host written with percent-encoded letters was not normalized the same way). It only comes in through the MCP server, which is off by default.
- **ip-address** bumped 10.7.0 to 10.7.3, closes [GHSA-j6r3-76f7-8jcv](https://github.com/advisories/GHSA-j6r3-76f7-8jcv) and [GHSA-h3mg-xc3c-68pw](https://github.com/advisories/GHSA-h3mg-xc3c-68pw) (moderate: subnet checks across IPv4 and IPv6, and unbounded work on a long IPv6 address). It only comes in through the MCP server's rate limiter.
- **brace-expansion** bumped 5.0.9 to 5.0.12 and 2.1.4 to 2.1.7, closes [GHSA-q2hr-2g5m-vwhr](https://github.com/advisories/GHSA-q2hr-2g5m-vwhr) (moderate: slow expansion of a crafted pattern). Build tooling only; neither the app nor the server uses it.
- `npm audit` reports 0 vulnerabilities for the app and the server.

---

## [1.4.0-dev04] - 2026-09-29 (pre-release)

A dev pre-release of the 1.4.0 minor. Spanish, a Support page in Settings, uploads that say what went wrong, and security updates.

### Added

- **Spanish.** CookTrace can be used in Spanish: pick it in Settings → Regional & Units, or it follows your browser or phone. Translated almost in full by @herver1971 on Weblate. Thank you!
- **Settings has a Support page**, next to About: Ko-fi and GitHub Sponsors, plus free ways to help (star the repo, report a bug, translate). It replaces the support row that used to sit in About.

### Changed

- **The in-app updater reuses an update it already downloaded.** Coming back to Updates goes straight to installing instead of downloading the whole APK again, and the button says Install. Older downloads are cleared so they stop piling up on the phone.
- **About links to the TraceApps family** instead of naming the other apps, a list that had already gone out of date.

### Fixed

- **A file of the wrong type, or over the size limit, is turned away with a clear message.** Uploading one answered with a server error instead of saying what was wrong. A file that is too large now says what the limit is.
- **A cookbook cover uploads from Manage, and so does a recipe video.** Both said "Upload failed" and saved nothing, although the file had already reached your server. Manage → Cookbooks is the only place a smart cookbook gets its cover, so smart cookbooks could not have one at all. Thanks to @herver1971 for the report and the diagnosis in [#63](https://github.com/TraceApps/cooktrace/issues/63).
- **A cookbook cover picked with no connection is saved as a picture file** once you are back online, not stored whole inside the cookbook, where it made every list of cookbooks heavier to load. Updating a cookbook now checks its cover the way creating one always did.
- **The shopping list's Add button fits on a phone.** On a phone-width screen the button beside the item picker ran off the right edge, leaving only "+ A" showing.
- **Settings pages line up with the section list** on desktop and foldables. Most pages started 12px below the list beside it.
- **The Settings section list keeps its place** on desktop and foldables. Every click in it scrolled the list back to Profile.


### Security

- **multer** bumped 2.3.0 to 2.4.0, closes [GHSA-3pph-fpjx-jg34](https://github.com/advisories/GHSA-3pph-fpjx-jg34) (moderate: an upload cut off at just the wrong moment could leave its file behind on disk). Both routes that write uploads to disk require signing in.
- **undici** bumped 6.28.0 to 6.29.0, and the copy cheerio uses 7.29.0 to 7.30.0, closes [GHSA-3wwx-pv8p-q78v](https://github.com/advisories/GHSA-3wwx-pv8p-q78v) (moderate: a WebSocket server could crash the process). CookTrace opens no WebSocket connections.
- **nodemailer** bumped 9.1.1 to 10.0.12 on the server, closes [GHSA-6vj9-mwq6-2f5v](https://github.com/advisories/GHSA-6vj9-mwq6-2f5v) (moderate: separate mail transports could share one TLS server name). Removed from the web app's own dependencies, where nothing used it.
- `npm audit` reports 0 vulnerabilities for the app and the server.
---

## [1.4.0-dev03] - 2026-09-27 (pre-release)

A dev pre-release of the 1.4.0 minor. A first pass at foldables, and search that no longer cares about accents.

### Added

- **Preliminary foldable support.** Half open like a book, the crease becomes a divider rather than something content sits across:
  - A recipe opens like a cookbook: the ingredients on the page left of the fold, the method on the right.
  - Settings puts its section list on one side and the section itself on the other.
  - Shopping deals its aisles into columns, and the pantry spotlight shows when there is room for it.
  - The cook diary keeps its toolbar under the header, and a year of cooking fits the width.
  - Manage splits its rail and its grid on the room available.
  - Dialogs, sheets, running timers and Trace keep off the crease, and a menu opened near it takes the roomier side rather than being cut in half by the hinge.
  - In laptop posture Trace sits on the half lying flat, leaving the recipe readable on the half standing up.
  - Recipes, lists and photos still cross the fold freely, since an opened foldable is a bigger screen to read on.
  - Diagnostics reports what the hinge is doing, so you can tell whether your phone reports one at all.

### Fixed

- **Search ignores accents.** Typing "oregano" finds "Orégano", "cafe" finds "Café", "limon" finds "Limón". This holds for the pantry, recipes, cookbooks, the cook diary, tags, units, the Manage lists, Settings, Trace, the public API and the MCP tools, on names and brands alike. A kitchen kept in Spanish, Portuguese, French or another language with accents no longer looks like the item is missing because nobody types the accent on a phone. Text without accents matches exactly as before. Thanks to @herver1971 for the report and the pantry fix in [#62](https://github.com/TraceApps/cooktrace/pull/62).
- **The All search shows your own pantry again.** With the All chip, or several sources pinned, the pantry part of the results was always empty. Your items appear alongside the OFF, USDA and NutriTrace results now, badged as yours, and tapping one opens that item instead of starting a duplicate of it.
- **The cook dashboard no longer disappears after one failed stats call.** A single failed request at launch hid the heatmap and the summary tiles for the whole session, with no retry. The heatmap shows on its own data now, and the stats call retries once.
- **A connection problem says what kind it was.** When the app cannot reach your server, the diagnostic log records the kind of failure and how long it waited. A timeout, an address that would not resolve, a refused connection and a rejected certificate all used to read "Failed to fetch".

### Security

- No dependency changes. `npm audit --omit=dev` reports 0 vulnerabilities for the app and the server.

---

## [1.4.0-dev02] - 2026-09-25 (pre-release)

Second dev pre-release of the 1.4.0 minor. Three fixes, each from a real
install: the image not starting on some virtual machines, the in-app
updater offering the watch build to phones, and the pantry stock check
that could not be unticked.

### Fixed
- **The Docker image would not start on some virtual machines**, stopping with "Illegal instruction" before the server came up ([#59](https://github.com/TraceApps/cooktrace/issues/59), thanks @bajtekv). The PDF reader used for recipe imports loads a graphics library whose prebuilt binary needs CPU instructions that some virtual CPUs, including QEMU's default, do not provide. Loading it killed the whole process at startup, and that kind of crash cannot be caught. PDFs are now read in a separate short-lived process, so the server starts and runs normally everywhere, and on a machine whose CPU cannot run the reader only PDF import is affected, with a message saying so rather than a dead container. A PDF that takes more than a minute is given up on instead of holding the request open.
- **The in-app updater can no longer hand a phone the watch build.** A release carries both APKs, and they share a package id so the watch app installs straight over the phone one. The updater took whichever `.apk` the release listed first, which is upload order and no promise at all. It now picks the phone's build by name, and offers nothing at all rather than a watch build.

- **The check on a pantry item can be unticked again, and ticking it puts 1 in On Hand.** Tapping + on an item's photo marked it in stock but left On Hand blank, and from then on the check could not be unticked: every tap marked it in stock again, and the only way out was opening the item and typing 0. The item's own sheet also showed it as Out of Stock while the card showed it checked. Ticking now sets On Hand to 1 (or keeps the number that was there), unticking sets it to 0, and the card, the button and the sheet agree. [#55](https://github.com/TraceApps/cooktrace/issues/55)

---

## [1.4.0-dev01] - 2026-09-22 (pre-release)

First dev pre-release of the 1.4.0 minor. Two headlines: CookTrace on a watch, with your shopping list and a recipe you can cook from, and offline mode, so a supermarket with no signal stops being a problem. Also in: kitchen roles, so a household can share a recipe library without sharing the keys to the server, update checks that are off until you ask for them, and fonts served by your own instance instead of Google.

### Added

- **Kitchen roles, so a household can share one recipe library without sharing the keys to the server** ([#52](https://github.com/TraceApps/cooktrace/issues/52)). A recipe shared into a Kitchen used to be read-only for everyone but its owner, so fixing a quantity meant asking them or making everyone an admin. Each member now has a role its Head Chef sets: a Sous Chef edits what is shared into the Kitchen, a Line Cook cooks from it. Deleting, sharing onward, visibility, category, rating and favourites stay with the owner. A Kitchen can also be handed to another member, which is the way out of the old "owner cannot leave" dead end. Thanks to @herver1971 for the idea and the first implementation in [#53](https://github.com/TraceApps/cooktrace/pull/53). [Kitchens](https://traceapps.github.io/docs/cooktrace/kitchens/).
- **CookTrace on your wrist.** A Wear OS app for watches running Wear OS 3 and up. The shopping list is its home: your list by aisle, ticked off with a trolley in one hand, working in a shop with no signal. Press Cook on the phone and the recipe arrives on the watch as two checklists, ingredients and steps, and a step that says "simmer for 20 minutes" offers that timer rather than making you dial it. Several timers run at once and each buzzes on your wrist. "I cooked this" writes straight into your cook diary. Either device can tick something off and the other follows. [Wear OS](https://traceapps.github.io/docs/cooktrace/wear/).
- **Offline mode** ([#211](https://github.com/TraceApps/nutritrace/issues/211) in NutriTrace, the same idea here). A supermarket with no signal is the case this is built for: your shopping list opens, you can add, tick, edit, remove and clear, and it is all there when you come back into range. Recipes, cookbooks, the pantry and the diary read from what this browser has already seen, pictures included, so you can cook from a recipe with no signal. What you change goes up on its own when the connection returns, as the very requests the app would have made. The menu button shows an amber cloud while anything is waiting. [Cook and shop without a connection](https://traceapps.github.io/docs/cooktrace/features/#offline).
- **What else works in offline mode.** The pantry (adding, editing, removing, in or out of stock), the cook diary, your recipes and their notes, settings, your profile and picture, and photos everywhere you can attach one: what you cooked, a recipe's own photo, a cookbook cover and a pantry item.
- **Offline mode says what it cannot reach.** Importing recipes, sharing a recipe or cookbook, kitchens and their members, Trace and anything admin need a connection. A change your server refuses is set aside and named in plain words, everything else still goes up, and the reason is written to the diagnostics log, while a server that is merely busy is retried instead.

### Changed

- **Update checks are off until you turn them on, and your server does the asking.** Every browser and phone used to ask GitHub directly every 4 hours. Setup now asks, skipping the question leaves checks off, and a fresh install contacts nothing on its own. Existing installs keep checking as before. `UPDATE_CHECK=off` keeps them off for good. Reported on r/selfhosted.

### Fixed

- **A list you have already opened is still there offline after your changes go up.** When queued work reached your server, the app dropped its copy of the lists that change touched so they would be read again, but nothing reads a screen you do not open. Come back offline without opening it and your shopping list said it needed a connection, empty. Those lists are read back the moment the change goes up now.
- **A browser low on room keeps your shopping list.** Making space for something you changed cleared the whole copy at once, taking the list you were standing in the shop with. It now gives up the oldest half first, and only clears everything if that is still not enough. What the browser keeps also counts a read as recent use, so the list you look at is the last thing dropped rather than the first.
- **"A New Version Is Available" on the web now says what it means, and Reload works.** The browser banner used the Android wording and its Reload button could do nothing at all, and a tab left open never noticed a new version. Same fix in all four Trace apps.
- **Ticking things off on the phone no longer wakes the watch once per tap.** Each change was sent to the watch on its own, so a shop run kept the radio busy; they go in one batch now.
- **The Trace button no longer covers what's on top of it.** It floated above every sheet and dialog, so wherever you had dragged it, it could sit over a title or a button. Same fix as NutriTrace [#233](https://github.com/TraceApps/nutritrace/issues/233).
- **The installed app survives a reload with no connection.** It kept only a fallback page, so its own code came from the network and reopening it in a dead zone left a blank screen.
- **Something deleted while online stays deleted when the connection goes.** An older copy of the list could be carried over, so what you removed came back the moment you were offline. Reported in testing.
- **A photo kept offline is scaled to something a request comfortably carries**, so your server never turns it away after you have been told it was saved.
- **Adding a photo with no connection no longer fails on an installed app.** The part of the app that keeps a photo was fetched from your server at the exact moment there was nothing to fetch from.
- **A change made with no connection is answered in the shape that screen expects**, so nothing looks like it failed when it was saved and waiting.
- **A picture kept offline holds its transparency, and an unusual camera format is converted rather than lost.** A drawing could come back with a black background, and an iPhone's HEIC would have been refused on arrival without saying so.
- **The copy this browser keeps now has a ceiling**, and if storage runs out, what you have changed is kept and the copy makes way for it.
- **A sync no longer empties the copy this browser keeps.** Everything was cleared once the queue went up, so losing signal again left you with nothing to look at.
- **Work changed while a sync was running no longer waits for you to do something else** before it goes up.
- **What a row created offline became is now remembered on disk**, not just while the page stays open, so a sync that stopped halfway can't leave work queued against an id your server never had.
- **Fonts are served by your own instance.** The app loaded Inter and the icon font from Google on every page load, so Google saw the address of everyone who opened it, whatever your settings said. Reported on r/selfhosted.

### Security

- No security fixes this cycle. `npm audit` reports 0 vulnerabilities for the app and the server, and there are no open Dependabot alerts. The privacy changes above (fonts, update checks) came out of a review on r/selfhosted.

---

## [1.3.0] - 2026-09-20

Minor release. Big themes: CookTrace opens up to other software (a Model
Context Protocol server, personal access tokens, outgoing webhooks, a
public REST API, and NutriTrace federation in both directions), a
smarter shopping list, and a batch of Android fixes.

**Action needed when you update: the container now listens on port 3003
instead of 3001.** If your compose file has `"3003:3001"`, change it to
`"3003:3003"`; if a reverse proxy or tunnel reaches the container
directly (`cooktrace:3001`, or a Traefik `loadbalancer.server.port=3001`
label), point it at `3003`. Until you do, CookTrace won't respond after
the update. Installs that set `PORT` themselves are not affected, and
the host port stays 3003, so bookmarks and the Android app's server
address keep working.

### Changed

- **The container now listens on port 3003, the same as the host port. Action needed when you update.** The image used to listen on 3001 inside the container while the sample compose file published it on 3003, so the two numbers never matched, and 3001 was also NutriTrace's port. Both are 3003 now. See the note above for what to change. The weekly summary email's Open CookTrace button, used when no app URL is set, pointed at `localhost:3000` and now points at `localhost:3003`, and running from source starts the server on `:3003`, so it no longer collides with a NutriTrace checkout on the same machine.
- **Trace settings now match NutriTrace.** The Base URL and API Key fields save when you leave them (or press Enter) instead of through a Save button beside each field, which on a phone in portrait sat past the edge of the screen; the connection is only re-tested when the value changed. On a server where AI is configured through environment variables, the section says so, shows the provider and model the server actually uses, and hides the base URL and API key fields. Smart Log gains a Voice Input Language setting for when you speak a different language than your device is set to.
- **The shopping list fills the screen on desktop.** On wide screens the aisle and recipe cards sat in rows as tall as their tallest card, leaving empty space under the short groups. Short groups now stack into that space, and the cards re-pack as groups collapse, items are checked off, or the window is resized. Phones and Flat view are unchanged.
- **Food Sources settings reorganized.** NutriTrace Federation now lives inside Settings, Food Sources under its own "NutriTrace" sub-heading (between USDA and Barcode Scanner) instead of a separate top-level section, since federation is currently used purely as another food source.
- **Sync status pill in the sidebar**, with one colour rule for sync state across the app.
- **Claude Fable 5.1 in Trace's model list.** It is now the most capable Claude option; Fable 5 stays selectable, marked as previous.

### Added

- **Model Context Protocol (MCP) server.** CookTrace exposes a read + write + destructive MCP endpoint at `/api/mcp` so Claude Desktop, Cursor, Codex, and other MCP-aware agents can search recipes, browse the pantry and shopping list, log a cook, and (with the right scope) create recipes or pantry items. Fourteen tools across three independently-gated tiers (`mcp:read` / `mcp:write` / `mcp:destroy`), each requiring both a server-side env flag and a matching token scope. Off by default. See [docs/cooktrace/mcp.md](https://traceapps.github.io/docs/cooktrace/mcp/).
- **Personal access tokens.** New Settings, API Tokens section (admin, multi-user mode) to mint, scope, and revoke tokens. Shared by MCP, the public API, and federation.
- **Outgoing webhooks.** Configure a target URL in Settings, Webhooks and CookTrace fires a signed HTTP POST the instant a recipe is logged as cooked, the shopping list is fully checked off, or a pantry item runs out of stock. Off by default (`WEBHOOKS_ENABLED=1`). HMAC-SHA256 signed, 3 delivery attempts with backoff, and a "send test event" button. Target URLs are validated against an SSRF guard. See [docs/cooktrace/webhooks.md](https://traceapps.github.io/docs/cooktrace/webhooks/).
- **General-purpose public REST API** at `/api/v1/cook-diary`, `/api/v1/shopping`, and a pantry stock write route, for your own scripts and automations. Off by default (`PUBLIC_API_ENABLED=1`; `PUBLIC_API_WRITE_ENABLED=1` unlocks the writes). Reuses the `mcp:read`/`mcp:write` token scopes. See [docs/cooktrace/public-api.md](https://traceapps.github.io/docs/cooktrace/public-api/).
- **NutriTrace federation, both directions.** NutriTrace can now pull your CookTrace recipes (`GET /api/v1/recipes`, with per-ingredient nutrition resolved through variant/generic inheritance) and your pantry (`GET /api/v1/pantry`, leaf rows shaped for NT's foods library, with search and paging). Gated by new `read:recipes` and `read:pantry` token scopes, independent of each other and of MCP.
- **NutriTrace joins the Pantry search chips.** A connected NutriTrace instance's food catalog is a fourth search source alongside Open Food Facts and USDA when adding a pantry item, picked the same way (chip, long-press to pin, included in "All" mode).
- **Shopping API for sister apps.** A `shopping` token scope covering list, add, check, and clear, always on and reaching nothing but the shopping list. It is what NoteTrace uses to send a checklist's items across and show the list back.
- **The shopping list combines duplicate items.** In By Aisle and Flat views, items with the same name and unit show as one row with the amounts added up and a pill for each recipe they came from. Checking, removing, dragging or re-aisling that row applies to every copy behind it. Different units stay separate, and a copy with no amount makes the row show none rather than a wrong total. By Recipe view still lists each recipe's own items, and nothing changed in the database, sync, or the Android app's storage.
- **Clear Checked can restock your pantry.** The confirmation lists the matching pantry items that are currently out of stock, ticked by default, so what you bought goes back in stock without a second trip through the Pantry tab. An item is only offered when the row is linked to a pantry item or its name matches exactly one; a generic such as Milk gets a dropdown for which variant you bought; the toast has an Undo.
- **Support the iOS fund.** The README and Settings, About name what the fund covers.

### Fixed

- **The shopping list froze mid-drag.** Reordering threw an `each_key_duplicate` error and left the page unresponsive, because the drag library renames its placeholder to the dragged row's own id one frame after a drag starts, so a fast pointer move could hand Svelte the same id twice.
- **Shopping search crashed when two pantry items shared a name.** Suggestions are deduplicated by name inside the shared picker, which also protects the seven other screens that use it (recipe category, tags, tools, pantry category, cookbook tags, Kitchens invite).
- **Cook history and comments returned 403 on a recipe shared with you.** Both reads checked only ownership or group visibility and ignored the kitchen share that granted access to the recipe itself.
- **Marking a pantry item back in stock left its quantity at 0**, so it still read as out of stock and couldn't be toggled out again. An explicit `null` quantity now clears the stored value instead of being treated as "leave unchanged".
- **Pantry "Expiring Soon" showed already-expired items as still counting down** on wide screens (for example "63d past" instead of "Expired"). The ribbon lists both soon-to-expire and already-expired items, so it is now titled "Expiring & Expired".
- **An expanded generic pantry item's photo ballooned to a huge size on desktop** when it had variants.
- **Android: the back button closes what's open first.** With a sheet, dialog, menu or photo viewer open, back left the page underneath with it still showing. Back now closes the newest sheet, dialog, menu, picker, photo viewer or Trace chat first, one at a time, then the sidebar, then goes back a page.
- **Android: dragging the Trace button or a reorder handle no longer refreshes the page.** Dragging those while scrolled to the top was treated as pull-to-refresh. Pulling down anywhere else still refreshes.
- **Android: sheets and dialogs stay below the status bar**, including with the keyboard up, where the JSON import dialog's buttons could sit off the top of the screen. Same fix as NutriTrace [#228](https://github.com/TraceApps/nutritrace/issues/228).
- **Error and delete colours come from the theme.** Everything used an `--error` token that was never defined, so it fell back to two different hardcoded reds and ignored the light theme. They all use the real `--danger` token now.

### Security

- **Comments could be posted to any recipe by ID.** `POST /api/recipes/:id/comments` had no ownership, share, or visibility check at all; it now requires the same access reading comments does.
- **Backup archives are no longer reachable from the public uploads directory.** `BACKUPS_PATH` defaults to a directory inside `UPLOADS_PATH`, and `/uploads` is served ahead of the auth middleware so an Android WebView `<img>` can load images without an `Authorization` header. A full-backup ZIP sitting there was fetchable by URL, while every `/api/full-backup` route is admin-only. It now returns 404. Scheduled backups are off by default, so an install that never enabled them and never created one by hand had nothing there to reach, and there is no directory listing, so a filename had to be known or guessed. The archive holds a full database dump, so if yours has been internet-facing with backups enabled, a look through your access log for `/uploads/backups/` will settle it either way. A custom `BACKUPS_PATH` elsewhere inside the uploads directory is covered too.
- **Uploads** are served from a sandboxed set of safe extensions.
- **multer** bumped 2.2.0 to 2.3.0, closes a HIGH advisory (denial of service via aborted uploads holding file handles open).
- **nodemailer** bumped 9.0.3 to 9.1.1 (root and server), closes a moderate advisory (recipient-header validation bypass).
- **adm-zip** bumped 0.6.0 to 0.6.1, closes the symlink-extraction advisory.
- **devalue** bumped 5.8.1 to 5.9.4, closes [GHSA-9rgm-9g3h-6x36](https://github.com/advisories/GHSA-9rgm-9g3h-6x36) (denial of service via malformed input, moderate).
- `npm audit` reports 0 vulnerabilities for the app and the server.

---

## [1.3.0-dev.03] - 2026-09-19 (pre-release)

Third dev pre-release of the 1.3.0 minor. **Action needed when you
update:** the container now listens on port 3003 instead of 3001 (see
Changed). Also Android fixes for the back button, pull-to-refresh and
dialog placement, webhooks for changes made in the Android app, and a
desktop shopping layout that fills the screen.

### Changed

- **The container now listens on port 3003, the same as the host port. Action needed when you update.** The image used to listen on 3001 inside the container while the sample compose file published it on 3003, so the two numbers never matched, and 3001 was also NutriTrace's port. Both are 3003 now. If your compose file has `"3003:3001"`, change it to `"3003:3003"`; if a reverse proxy or tunnel reaches the container directly (`cooktrace:3001`, or a Traefik `loadbalancer.server.port=3001` label), point it at `3003`. Until you do, CookTrace won't respond after the update. Installs that set `PORT` themselves are not affected, and the host port stays 3003, so bookmarks and the Android app's server address keep working. The weekly summary email's Open CookTrace button, used when no app URL is set, pointed at `localhost:3000` and now points at `localhost:3003`, and running from source starts the server on `:3003`, so it no longer collides with a NutriTrace checkout on the same machine.
- **The shopping list fills the screen on desktop.** On wide screens the aisle and recipe cards sat in rows as tall as their tallest card, leaving empty space under the short groups. Short groups now stack into that space, so more of the list fits without scrolling, and the cards re-pack as groups collapse, items are checked off, or the window is resized. Phones and Flat view are unchanged.

### Fixed

- **Dragging the Trace button or a reorder handle no longer refreshes the page.** In the Android app connected to a server, dragging the Trace button, a shopping list or recipe ingredient handle, or a cookbook card downward while the page was scrolled to the top was treated as pull-to-refresh and synced. Dragging those no longer counts as a pull; pulling down anywhere else still refreshes as before.
- **The Android back button closes what's open first.** Back only knew how to go back a page, so with a sheet, dialog, menu or photo viewer open it left the page underneath with it still showing. Back now closes the newest sheet, dialog, menu, picker, photo viewer or Trace chat first, one at a time, the same as its own close button (a dialog closes as Cancel, and the camera stops). The sync merge questions still need an answer, so back leaves them open. It also closes the slide-out sidebar if that's showing. With nothing open, back goes back a page and then offers to exit, as before.
- **Sheets and dialogs stay below the status bar.** The JSON import dialog, with the keyboard up, started above the top of the screen, so its close button and its Import button couldn't be reached; on a tall phone it reached under the status bar even without the keyboard. The same could happen to the shopping list and Cook Diary dialogs, Log a Cook, the photo viewer, the cookbook dialogs, the other import dialogs and the shared sheet used across the app. The Android app draws under the status bar, and these were capped only at a share of the screen, so one that filled its cap (a tall one, or any with the keyboard up) could start under the status bar. They now always stop below it and scroll their content instead. Nothing changes where there's room, or on a computer. Same fix as NutriTrace [#228](https://github.com/TraceApps/nutritrace/issues/228).
- **Webhooks never fired for changes made in the Android app.** The app saves locally and uploads through sync, and the sync upload ran Kitchen auto-share but no webhook checks, so cooking a recipe, finishing the shopping list, or running out of a pantry item on the phone sent nothing. The upload now fires `meal.cooked`, `shopping_list.completed` and `pantry.out_of_stock` on the same transitions the web routes use, after the write commits, and sends one completion event per upload however many items it checked.

### Security

- **devalue** (pulled in by Svelte) bumped 5.8.1 → 5.9.4, closes [GHSA-9rgm-9g3h-6x36](https://github.com/advisories/GHSA-9rgm-9g3h-6x36) (denial of service via malformed input, moderate).

---

## [1.3.0-dev.02] - 2026-09-17 (pre-release)

Second dev pre-release of the 1.3.0 minor. Outgoing webhooks and a
general public REST API, a shopping API for sister apps, shopping-list
items that combine and can restock the pantry, plus a batch of fixes
found in a review of everything since dev.01.

### Added

- **Outgoing webhooks.** Configure a target URL in Settings, Webhooks and CookTrace fires a signed HTTP POST the instant a recipe is logged as cooked, the shopping list is fully checked off, or a pantry item runs out of stock. Off by default (`WEBHOOKS_ENABLED=1`). HMAC-SHA256 signed, 3 delivery attempts with backoff, a "send test event" button to verify a target without waiting for a real event. Target URLs are validated against a shared SSRF guard (blocks loopback/private/link-local/cloud-metadata addresses unless `ALLOW_PRIVATE_WEBHOOK_URLS=1`), the same guard image-localizer.js now uses internally for its own external-image downloads. See `docs/webhooks.md`.
- **General-purpose public REST API** at `/api/v1/cook-diary`, `/api/v1/shopping`, and a pantry stock write route, for your own scripts and automations rather than the NutriTrace federation contract the rest of `/api/v1` documents. Off by default (`PUBLIC_API_ENABLED=1`; `PUBLIC_API_WRITE_ENABLED=1` additionally unlocks logging a cook, checking a shopping item, and updating pantry stock). Reuses the `mcp:read`/`mcp:write` token scopes MCP already defines, one token works for both interfaces. See `docs/public-api.md`.
- **Shopping API for sister apps.** A `shopping` token scope covering list, add, check, and clear, so a sister app (NoteTrace) can drive the list without the general public API switch.
- **The shopping list combines duplicate items.** In By Aisle and Flat views, items with the same name and unit show as a single row with the amounts added up and a pill for each recipe they came from. Checking, removing, dragging or re-aisling that row applies to every copy behind it; editing the amount folds them into one item, while editing just the name or unit keeps each recipe's own amount. Different units stay separate, and a copy with no amount makes the row show none rather than a wrong total. By Recipe view still lists each recipe's own items, and nothing changed in the database, sync, or the Android app's storage.
- **Clear Checked can restock your pantry.** The confirmation now lists the matching pantry items that are currently out of stock, ticked by default, so what you bought goes back in stock without a second trip through the Pantry tab. An item is only offered when the row is linked to a pantry item or its name matches exactly one, a generic like Bread gets a dropdown to pick the variant, and the toast has an Undo.
- **Support the iOS fund.** The README and Settings, About name what the fund covers (both developer accounts, tax and fees included).

### Changed

- **Trace settings now match NutriTrace.** The Base URL and API Key fields save when you leave them (or press Enter) instead of through a Save button beside each field, which on a phone in portrait sat past the edge of the screen; the connection is only re-tested when the value changed. On a server where AI is configured through environment variables, the section now says so at the top, shows the provider and model the server actually uses (rather than your own settings, greyed out), and hides the base URL and API key fields since the server holds them. Smart Log gains a Voice Input Language setting for when you speak a different language than your device is set to.
- **Claude Fable 5.1 in Trace's model list.** It is now the most capable Claude option; Fable 5 stays selectable, marked as previous.
- **Sync status pill in the sidebar**, with one colour rule for sync state across the app.
- Toasts can now carry an action button, which the restock flow uses for Undo.

### Fixed

- **The shopping list froze mid-drag.** Reordering threw `each_key_duplicate` and left the page unresponsive: svelte-dnd-action renames its placeholder to the dragged row's own id one frame after a drag starts, so a fast pointer move could hand Svelte the same id twice.
- **Shopping search crashed when two pantry items shared a name.** Suggestions are now deduplicated by name inside the shared picker, which also protects the seven other screens that use it (recipe category, tags, tools, pantry category, cookbook tags, Kitchens invite).
- **Cook history and comments returned 403 on a recipe shared with you.** Both reads checked only ownership or group visibility and ignored the kitchen share that granted access to the recipe itself.
- **Marking a planned meal as cooked never fired `meal.cooked`.** The webhook was wired into the two insert paths but not into the update that flips a planned entry, which is how the Diary does it.
- **`PATCH /api/v1/pantry/:id/stock` returned 403 for a write-scoped token.** The read-only federation router gated every method on `read:pantry`, so the documented write route was unreachable.
- **Settings, Webhooks could not save anything.** Its requests carried no CSRF header (or Bearer token on native), so create, enable/disable, delete and test all came back 403.
- **Marking a pantry item back in stock left its quantity at 0**, so it still read as out of stock and could not be toggled out again. An explicit `null` quantity now clears the stored value instead of being treated as "leave unchanged".

### Security

- **Comments could be posted to any recipe by ID.** `POST /api/recipes/:id/comments` had no ownership, share, or visibility check at all; it now requires the same access reading comments does.
- **MCP read tools were handed to a `mcp:write`-only token.** Read tools registered unconditionally, so only two of the three advertised tiers were really enforced. Each tier now requires its own scope.
- **Backup archives are no longer reachable from the public uploads directory.** `BACKUPS_PATH` defaults to a directory inside `UPLOADS_PATH`, and `/uploads` is served ahead of the auth middleware so an Android WebView `<img>` can load images without an `Authorization` header. A full-backup ZIP sitting in that directory was therefore fetchable by URL, while every `/api/full-backup` route is admin-only. It now returns 404 like anything else outside the served set. Scheduled backups are off by default, so an install that never enabled them and never created one by hand had nothing there to reach; there is no directory listing either, so a filename had to be known or guessed. The archive holds a full database dump, so if yours has been internet-facing with backups enabled, a look through your access log for `/uploads/backups/` will settle it either way. The exclusion tests the resolved filesystem path rather than the request URL, since `express.static` percent-decodes a path before opening the file while a route prefix matches the raw one, and the two disagree on exactly the inputs an attacker would pick. A custom `BACKUPS_PATH` pointing somewhere else inside the uploads directory is now covered too, rather than only the default `backups` name.
- **The SSRF guard classified only the first resolved address.** A host publishing both a public and a private record could pass the check and then be connected to privately, since the request that follows resolves independently. Every resolved address must now pass.
- **adm-zip** bumped 0.6.0 → 0.6.1, closing the symlink-extraction advisory (no fixed release existed when this was last reviewed).
- **Uploads** are served from a sandboxed set of safe extensions.

---

## [1.3.0-dev.01] - 2026-09-10 (pre-release)

NutriTrace can now pull a user's CookTrace recipes and pantry directly
through a new read-only federation API, CookTrace gets a Model
Context Protocol server for AI agents, and NutriTrace joins Open Food
Facts and USDA as a fourth Pantry search source. Plus a pantry
display bug fix and dependency security bumps.

### Added

- **NutriTrace can pull CookTrace recipes.** New `GET /api/v1/recipes` (search) and `GET /api/v1/recipes/:id` (full detail) let a connected NutriTrace instance search and import a recipe as an NT meal: servings, portion/unit, image, the stored nutrition rollup, and a per-ingredient nutrition snapshot resolved through variant/generic inheritance (an ingredient linked to a generic whose variants each carry their own numbers still ships real values instead of a blank). Gated by a new `read:recipes` token scope, independent of the MCP scopes.
- **NutriTrace federation: pantry-read endpoint.** New `GET /api/v1/pantry` returns every leaf pantry row for the token owner (standalone items and variants), shaped for direct POST into NutriTrace's foods library. Generic parents that have variants are deliberately skipped: their leaf variants carry the real nutrition, and a placeholder next to the leaves in NT's foods list would be misleading. Variant rows carry the parent name in the display name ("Flour, Bread") so they read cleanly on the NT side. Uses the same 4-level nutrition resolver `/api/v1/recipes` uses, and derives calories from carbs / protein / fat via Atwater factors when a pantry row only stored macros. Gated by the new `read:pantry` scope (independent of `read:recipes` so users can grant just one).
- **`/api/v1/pantry` gains `q`, `limit`, and `offset`.** Backs NutriTrace's Foods-tab CookTrace source chip (search-and-pick a single pantry row). Omitting `q` still returns everything, which is what a bulk import uses. Filtering and paging both run after the leaf-only pass, so `total` always counts importable rows rather than raw pantry rows. `q` matches the composed display name (plus brand and category), so a variant stored as "Bread" under a "Flour" generic is still found by typing `flour`.
- **`read:pantry` and `read:recipes` API-token scopes.** Ticked at token-creation time in Settings, API Tokens, New Token; independent of the MCP scopes and of each other.
- **Model Context Protocol (MCP) server.** CookTrace now exposes a read + write + destructive MCP endpoint at `/api/mcp` so Claude Desktop, Cursor, Codex, and other MCP-aware agents can search recipes, browse the pantry and shopping list, log a cook, and (with the right scope) create recipes or pantry items directly. Fourteen tools across three independently-gated tiers (`mcp:read` / `mcp:write` / `mcp:destroy`), each requiring both a server-side env flag and a matching token scope. Off by default. See [docs/cooktrace/mcp.md](https://traceapps.github.io/docs/cooktrace/mcp/) for setup.
- **Personal access tokens.** New Settings → API Tokens section (admin, multi-user mode) to mint, scope, and revoke tokens. Currently the sole consumer is MCP and NutriTrace federation; built as a general-purpose token store for future API surfaces.
- **NutriTrace joins the Pantry search chips.** A connected NutriTrace instance's food catalog is now a fourth search source alongside Open Food Facts and USDA when adding a pantry item, picked the same way (chip, long-press to pin, included in "All" mode).
- **Food Sources settings reorganized.** NutriTrace Federation now lives inside Settings → Food Sources under its own "NutriTrace" sub-heading (between USDA and Barcode Scanner) instead of a separate top-level section, since federation is currently used purely as another food source.

### Fixed

- **Pantry "Expiring Soon" spotlight showed already-expired items as still counting down** on wide screens (for example "63d past" instead of "Expired"). The ribbon deliberately lists both soon-to-expire and already-expired items together, so it's now titled "Expiring & Expired" and the day-count label reads "Expired" once a date has passed.
- **Expanded generic pantry item's photo ballooned to a huge size on desktop** when it had variants. A full-row grid span wasn't being respected by the photo's own full-width sizing.

### Security

- **multer** bumped 2.2.0 → 2.3.0, closes a HIGH advisory (denial of service via aborted uploads holding file handles open).
- **nodemailer** bumped 9.0.3 → 9.1.1 (root and server), closes a moderate advisory (recipient-header validation bypass).

---

## [1.2.0] - 2026-09-02

Minor release. Big themes: ingredient-to-step linking with inline Cook
Mode rendering, a wide-screen desktop pass across six main pages plus
the Cookbook view, real drag-and-drop cookbook reordering with a
settable cover image, and a large batch of fixes accumulated since
v1.1.3 (Kitchen auto-share, CSRF on import dialogs, email links behind
a reverse proxy, single-user-mode data adoption, pantry sort/search
edge cases, and more).

### Added

- **Ingredient links on recipe steps.** Editor gets a collapsible "Link ingredients" panel per step with chip toggles for every named ingredient. In Cook Mode each step renders its linked ingredients inline right below the step text so quantities are visible without scrolling back to the top. Tapping an inline ingredient checks it off in the top list too, and marking a step done cascades the check to its linked ingredients. Tandoor imports carry their existing step-to-ingredient adjacency across automatically ([#40](https://github.com/TraceApps/cooktrace/issues/40)).
- **Wide-screen desktop layouts across the six main pages.** Settings switches to a two-pane rail-plus-content shell matching NutriTrace and LiftTrace. Manage's section-swap gets a cross-fade plus a sort control and an "Unused" quick-filter chip. Shopping tiles category groups into a masonry grid with a sticky toolbar, auto-collapse for finished sections, and a progress bar. Diary switches its day list to a card grid on wide screens, with roomier Month cells (more cook pills fit per day) and bigger Photos tiles. Pantry gets a category-chip wrap, a variant-row span for expanded generics, and an amber "Expiring soon" ribbon. Recipes' loading skeleton renders more placeholder cards (8 to 12) so it fills a wide grid instead of leaving a gap under a short first batch. Recipe view, Recipe editor, and Cookbook view also get wider ultrawide-monitor caps so nothing is left with dead space on either side past ~1440-1480px.
- **Cookbook view gets search, drag-and-drop reorder, and a settable cover image.** Search box + sort dropdown (Manual Order / A-Z / Favorites First) once a cookbook has more than one recipe. Manual order supports picking a card up from anywhere on it (not just a small handle) and dropping it into a new position, with the rest of the grid sliding smoothly out of the way. Cover image is settable from the same picker recipe step photos use. Cookbook recipe cards also now match the Recipes tab's cards exactly (size, category badge, star rating, tags, pantry-match pill, uniform row heights); they were previously thinner and missing most of that.
- **Diary search + meal-type filter.** Sticky toolbar gains a text search across recipe names, notes, and cook name, plus Breakfast / Lunch / Dinner / Snack quick chips. Each day-header shows a cook-count pill.
- **Shared recipes get a category filter.** Chips are scoped to only the categories that appear in what other users shared with you (search and sort already applied there).
- **Kitchens invite autocomplete.** Type-to-narrow picker pulls from the server user list (multi-user mode only). Freeform typing still works as a fallback.
- **Admin inline edit user.** Full name and email edit in place from Settings → User Management. Username stays immutable as the stable identifier.
- **PWA update flow.** In-app prompt asks to reload when a new version is out. Red dot on the Settings nav icon while an update is pending. Update-check cadence is configurable (Hourly / Every 4 hours / Every 12 hours / Daily / Manual).
- **iOS PWA viewport lock.** Horizontal touch pan no longer drifts the whole page on iPhone Safari or the installed PWA. Rubber-band bounce stays contained inside the app.
- **Server honors `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY` env vars** via undici's `EnvHttpProxyAgent`, so every outbound scrape / import / AI call routes through a configured forward proxy without per-call-site changes. A missing scheme on either var now gives a clear startup error instead of an opaque one.

### Changed

- **Pantry source-chip (OFF / USDA / All) is now a filter, not an append.** With an active query, picking one of these hides the local pantry list and shows only that source's external results. Local pantry stays visible when the Pantry chip is picked or when the query is empty. Grid / list view toggle hides accordingly when the pantry list itself is hidden.
- **Move/Copy dialog's toggle slides between Move and Copy** instead of snapping, and dropped the redundant "(keep here too)" / "(remove from here)" explainer text.
- Profile page renders without its own header when opened from inside Settings; the Save button moves inline for the embedded view.
- Recipe close button reliably returns to the Recipes list from any origin.
- Cookbook import dialog's "Settings → Trace Assistant" link jumps straight to `/settings/ai` instead of the Settings index.

### Fixed

- **Kitchen auto-share was silently dropping every recipe created on the native Android app.** The mobile-write path (`/api/sync/push`) went straight to the DB and never called the fan-out hook, so Kitchen members saw nothing new from anyone cooking on their phone. Every recipe insert path now fans out uniformly. Toggling auto-share off then back on backfills any recipes created before this cut.
- **Kitchen "N recipes shared" count double-counted** in kitchens with two or more members. Now counts distinct recipes.
- **File / cookbook / URL / bulk import dialogs returned "Invalid CSRF token" on PWA.** Raw fetch calls now attach the CSRF header via a shared helper so every mutating import endpoint works ([#43](https://github.com/TraceApps/cooktrace/issues/43)).
- **Password reset links, invite links, and the SMTP test email's embedded logo rendered as `http://` behind a TLS-terminating reverse proxy**, which mail providers flagged as spam. Now honors `X-Forwarded-Proto` and `X-Forwarded-Host` ([#42](https://github.com/TraceApps/cooktrace/pull/42), thanks @clifmo).
- **Data left behind in single-user mode is adopted on upgrade.** Instances that already enabled user management on an earlier build had their unowned rows stranded for good. Startup now adopts them, once, when exactly one account exists.
- **Enabling user management no longer strands data written in single-user mode** ([TraceApps/docs#2](https://github.com/TraceApps/docs/issues/2)). Cookbooks, recipe / pantry categories, custom + disabled units, and Trace chat history are now claimed alongside recipes / pantry / diary / shopping, in one transaction.
- **Deleting an account no longer leaves its hidden-unit preferences behind.** `disabled_units` is now included in every account-removal path (self-delete, admin delete, disable user management, lockout recovery) and the OIDC first-login bootstrap.
- **Android native app showed a blank screen when opening a recipe someone shared with you.** The single-recipe read path now falls back to a server fetch on a local cache miss, instead of rendering against `null`.
- **Recipe step photos now persist.** They were being silently dropped on every save before.
- **Pantry items no longer disappear when sorted A-Z** if their category slug doesn't match a current pantry-categories catalog entry ([#41](https://github.com/TraceApps/cooktrace/issues/41), thanks @xiaojwus). Orphaned buckets now fall into Uncategorized instead of vanishing.
- **Variant Create button** enables when only an override name is typed. Button label now reflects which name will actually be created.
- **"All" mode pantry search results** render with full name, brand, barcode, and thumbnail instead of a blank row.
- **External OFF / USDA search results** render at full opacity instead of picking up the local out-of-stock dimming.
- **Split-chip pills (OFF, USDA)** light up as one unit on hover and active state instead of just the half the cursor is over.
- **Recipe save now guards against a stale or misbehaving client wiping `ingredients` / `steps` / `tags` / `tools`** by sending an empty value over existing content. Legitimate deletes via the per-item delete flows still work.
- **Clearing the Trace chat now asks for confirmation** instead of wiping the conversation on a single tap, with no way back.
- **Cook-diary rows with multiple broken phone-local photos now converge in one sync cycle** instead of one cycle per photo.
- **Missing-photo placeholder in the diary photos view** is more robust to future markup changes around it.
- **Ingredient-name suggestions on mobile no longer cover the keyboard and most of the screen.** The field used a native `<input list>` / `<datalist>` combo, which mobile WebViews render as their own OS-level picker with no awareness of the app's layout or the on-screen keyboard. Replaced with an in-app dropdown that positions itself against the actual visible viewport, same approach the unit picker next to it already used.

### Security

- **fast-uri** bumped 3.1.5 → 3.1.7, closes four HIGH advisories: [GHSA-5jgf-p345-68v8](https://github.com/advisories/GHSA-5jgf-p345-68v8), [GHSA-f65p-4m7j-42xc](https://github.com/advisories/GHSA-f65p-4m7j-42xc), [GHSA-fph4-wmhf-6fwf](https://github.com/advisories/GHSA-fph4-wmhf-6fwf), and [GHSA-jqff-g426-hqxp](https://github.com/advisories/GHSA-jqff-g426-hqxp) (host confusion and SSRF via malformed URI normalization).
- **browserslist** bumped 4.28.1 → 4.28.8, closes [GHSA-c83g-rgw3-j3cx](https://github.com/advisories/GHSA-c83g-rgw3-j3cx) (unbounded memory growth, HIGH) and [GHSA-73wf-gq98-2v4g](https://github.com/advisories/GHSA-73wf-gq98-2v4g) (crash / prototype write via untrusted stats file, HIGH).
- **@xmldom/xmldom** bumped 0.8.13 → 0.8.15, closes [GHSA-6gmq-8vp8-gcm6](https://github.com/advisories/GHSA-6gmq-8vp8-gcm6) (XML fragment injection, moderate).
- **qs** (server) bumped 6.15.3 → 6.16.0, closes [GHSA-x5fp-wj9c-mxmx](https://github.com/advisories/GHSA-x5fp-wj9c-mxmx) (array-limit bypass) and [GHSA-4mjr-xmp4-gh2g](https://github.com/advisories/GHSA-4mjr-xmp4-gh2g) (denial of service), both moderate.
- All standard transitive bumps via `npm audit fix` (client + server). `npm audit` and `npm test` both clean after.

---

## [1.2.0-dev.03] - 2026-08-30 (pre-release)

Third dev pre-release of the 1.2.0 minor. Cookbook view gets search,
drag-and-drop reorder, a settable cover image, and full card parity
with the Recipes tab.

### Added

- **Cookbook recipe grid gets search + sort.** Search box + sort dropdown (Manual Order / A-Z / Favorites First) appear once a cookbook has more than one recipe. A no-matches empty state shows when a search returns nothing. Smart cookbooks keep search but hide sort (their order comes from the saved filter).
- **Cookbook recipes are drag-and-drop reorderable.** Manual order supports picking a card up from anywhere on it and dropping it into a new position, with every other card sliding smoothly out of the way rather than popping to its new spot. Only active in Manual order view; a search or any other sort disables it, same as the old up/down buttons did.
- **Cookbook cover image is settable.** Tap the cover thumbnail (owner, non-smart cookbooks) to pick a new cover via the same image picker recipe step photos use.

### Changed

- **Cookbook recipe cards now match the Recipes tab exactly:** same size, same fields (category badge, star rating, tags, pantry-match pill), same uniform row heights. They were previously thinner and missing all of that; the server was pulling a narrower, unhydrated column set for cookbook reads than every other recipe-card endpoint uses.
- **Move/Copy dialog's toggle slides between Move and Copy** instead of snapping, and dropped the redundant "(keep here too)" / "(remove from here)" explainer text.
- Recipe view, Recipe editor, and Cookbook view content width now scales up further on ultrawide monitors instead of leaving dead space on either side past ~1440-1480px.

### Fixed

- **`HTTP_PROXY` / `HTTPS_PROXY` missing a scheme now gives a clear startup error** instead of an opaque one (port of a NutriTrace fix).

---

## [1.2.0-dev.02] - 2026-08-26 (pre-release)

Second dev pre-release of the 1.2.0 minor. One fix for a blank
screen when opening a shared recipe on the native Android app.

### Fixed

- **Android native app showed a blank screen when opening a recipe someone shared with you.** The single-recipe read path (`NtApi.getRecipe`) dispatches to the cached impl on native connected mode, which reads from local SQLite. Local only holds recipes the user owns (sync-push writes owned recipes), so any shared recipe id missed and the view rendered against `null`. The cached impl now falls back to a server fetch on a local miss, so shared recipes open correctly. Owned recipes still hit local first for offline / speed.

---

## [1.2.0-dev.01] - 2026-08-25 (pre-release)

First dev pre-release of the 1.2.0 minor. The version jumps past
1.1.4 because the accumulated scope on dev is well beyond patch:
whole desktop UI overhaul across six pages, ingredient-to-step
linking with Cook Mode inline render, PWA update prompt, admin
inline-edit user, kitchen invite autocomplete, iOS viewport lock,
plus the earlier single-user data-claim work. Roughly forty commits
since 1.1.4-dev02.

### Added

- **Ingredient links on recipe steps.** Editor gets a collapsible "Link ingredients" panel per step with chip toggles for every named ingredient. In Cook Mode each step renders its linked ingredients inline right below the step text so quantities are visible without scrolling back to the top. Tapping an inline ingredient checks it off in the top list too, and marking a step done cascades the check to its linked ingredients. Tandoor imports carry their existing step-to-ingredient adjacency across automatically ([#40](https://github.com/TraceApps/cooktrace/issues/40)).
- **Wide-screen desktop layouts across the six main pages.** Settings switches to a two-pane rail-plus-content shell matching NutriTrace and LiftTrace. Manage rail pins on scroll with a cross-fade on section swap plus a sort control and an "Unused" quick-filter chip. Shopping tiles category groups into a masonry grid with a sticky toolbar, auto-collapse for finished sections, and a progress bar. Diary condenses day-groups into a card grid with denser Month cells and Photos tiles. Pantry gets a category-chip wrap, a variant-row span for expanded generics, and an amber "Expiring soon" ribbon. Recipes gets skeleton-count parity with the grid.
- **Diary search + meal-type filter.** Sticky toolbar gains a text search across recipe names, notes, and cook name, plus Breakfast / Lunch / Dinner / Snack quick chips. Each day-header shows a cook-count pill.
- **Shared recipes search + sort + category filter.** Chips are scoped to only the categories that appear in what other users shared with you.
- **Kitchens invite autocomplete.** Type-to-narrow picker pulls from the server user list (multi-user mode only). Freeform typing still works as a fallback.
- **Admin inline edit user.** Full name and email edit in place from Settings → User Management. Username stays immutable as the stable identifier.
- **PWA update flow.** In-app prompt asks to reload when a new version is out. Red dot on the Settings nav icon while an update is pending. Update-check cadence is configurable (Hourly / Every 4 hours / Every 12 hours / Daily / Manual).
- **iOS PWA viewport lock.** Horizontal touch pan no longer drifts the whole page on iPhone Safari or the installed PWA. Rubber-band bounce stays contained inside the app.
- **Server honors `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY` env vars** via undici's `EnvHttpProxyAgent`, so every outbound scrape / import / AI call routes through a configured forward proxy without per-call-site changes.
- **Step photos persist.** Recipe step photos survive save-and-reload (they were being silently dropped on every save before).

### Changed

- Profile page renders without its own header when opened from inside Settings; the Save button moves inline for the embedded view.
- Recipe close button reliably returns to the Recipes list from any origin.
- Cookbook import dialog's "Settings → Trace Assistant" link jumps straight to `/settings/ai` instead of the Settings index.

### Fixed

- **Kitchen auto-share was silently dropping every recipe created on the native Android app.** The mobile-write path (`/api/sync/push`) went straight to the DB and never called the fan-out hook, so Kitchen members saw nothing new from anyone cooking on their phone. Every recipe insert path now fans out uniformly. Toggling auto-share off then back on backfills any recipes created before this cut.
- **Kitchen "N recipes shared" count double-counted** in kitchens with two or more members. Now counts distinct recipes.
- **File / cookbook / URL / bulk import dialogs returned "Invalid CSRF token" on PWA.** Raw fetch calls now attach the CSRF header via a shared helper so every mutating import endpoint works ([#43](https://github.com/TraceApps/cooktrace/issues/43)).
- **Password reset links, invite links, and the SMTP test email's embedded logo rendered as `http://` behind a TLS-terminating reverse proxy**, which mail providers flagged as spam. Now honors `X-Forwarded-Proto` and `X-Forwarded-Host` ([#42](https://github.com/TraceApps/cooktrace/pull/42), thanks @clifmo).
- **Data left behind in single-user mode is adopted on upgrade.** Instances that already enabled user management on an earlier build had their unowned rows stranded for good. Startup now adopts them, once, when exactly one account exists.
- **Enabling user management no longer strands data written in single-user mode** ([TraceApps/docs#2](https://github.com/TraceApps/docs/issues/2)). Cookbooks, recipe / pantry categories, custom + disabled units, and Trace chat history are now claimed alongside recipes / pantry / diary / shopping, in one transaction. Same handover runs whether the first account is created with a password or by the first OIDC sign-in.
- **Deleting an account no longer leaves its hidden-unit preferences behind.** `disabled_units` was missing from every account-removal path (self-delete, admin delete, disable user management, lockout recovery). Same incomplete list existed a second time in the OIDC first-login bootstrap; both paths now share one implementation.
- Show Shared Recipes toggle now mixes shared recipes into the main grid even when the owned list is empty. Search and filter apply uniformly across owned and shared.
- Recipes tab: search input, sort, and category chips render even when the owned count is zero if shared-mix is on.
- Various pantry polish (split-chip active state, chip typography parity, variant create button, source-chip filter, all-mode field shape, external-search opacity).

### Security

- CSRF header now attached to every raw-fetch mutating call so file / cookbook / URL / bulk imports enforce CSRF the same as every other POST ([#43](https://github.com/TraceApps/cooktrace/issues/43)).
- Password reset and invite URLs now land on the correct HTTPS origin behind a TLS proxy, preventing accidental link degradation to `http://` ([#42](https://github.com/TraceApps/cooktrace/pull/42)).
- No new dependencies. `npm audit` reports 0 vulnerabilities.

---

## [1.1.4-dev02] - 2026-08-16 (pre-release)

Second dev pre-release of the 1.1.4 patch. Six findings from the code
review of dev01: two silent data-loss guards on the recipe write path,
a sync photo reconcile that took multiple cycles to converge, and a
Trace confirmation dialog with UI polish.

### Fixed

- **Clearing the Trace chat now asks for confirmation.** A single tap on the header button previously wiped the entire conversation with no way back. Ports the same guard LiftTrace added in [TraceApps/lifttrace#50](https://github.com/TraceApps/lifttrace/pull/50) so behavior stays uniform across the three Trace apps. Also fixes a z-index bug where the confirm dialog opened behind the Trace panel.
- **Recipe save from a client sending flat-shape ingredients no longer silently reverts.** The server-side empty-guard required every ingredient element to expose an `.items` field (grouped shape). Any client sending the legacy flat shape (`[{name, quantity, unit}, ...]`) — older builds, AI generators, some importers — was misclassified as empty, so the caller's non-empty ingredients were silently dropped in favor of the server's prior JSON. Now distinguishes by whether the element carries an own `items` field.
- **Removing all tags from a recipe no longer silently reverts.** The tag chip UI's "remove all" edit sent `tags: []`, but the empty-guard treated that as "don't overwrite server tags", so on next refresh the tags reappeared. Tags removed from the guard list entirely — small blast radius (flat string array), common UI action, wrong tradeoff to preserve.
- **Cook-diary rows with multiple broken phone-local photos now converge in one sync cycle** instead of one cycle per photo. Prior implementation processed each broken photo as its own job and spliced the array during iteration, silently shifting later jobs' cached array indexes so only the first got rewritten each pass.
- **Missing-photo placeholder in the diary photos view no longer breaks silently if the tile markup gains a wrapper.** The `on:error` handler now uses `closest('.photo-tile')` / `closest('.lightbox-img-wrap')` instead of `parentElement`, so future DOM changes can't silently regress the fallback.

### Changed

- **Photo-reconcile SQL string literals switched to single quotes** (SQL standard) so the reconcile pass doesn't silently fail on any future `@capacitor-community/sqlite` build that disables `SQLITE_DQS_DML` (the SQLite team's own recommended default). The queries previously used SQLite's legacy double-quoted-string tolerance, which was silently OK today but would break on a strict-mode upgrade.
- **Pantry orphan-slug console warning no longer spams the console.** The warn sat inside a reactive block that re-runs on every keystroke; users with orphan-slug items previously saw it 3× per typed word. Deduped via a module-scope Set so each unique orphan slug logs at most once per page load.

### Security

- No new dependencies. `npm audit` reports 0 vulnerabilities.

---

## [1.1.4-dev01] - 2026-08-16 (pre-release)

First dev pre-release of the 1.1.4 patch. Bug fixes and pantry UI polish
from the last two weeks plus a server-side recipe-write safety guard.

### Fixed

- **Pantry items no longer disappear when sorted A-Z** if their category slug doesn't match a current pantry-categories catalog entry ([#41](https://github.com/TraceApps/cooktrace/issues/41), thanks @xiaojwus). The grouping code silently dropped orphaned buckets; they now fall into Uncategorized so nothing is invisible. Trigger isn't specific to Chinese category names, but non-ASCII category slugs are one common way to hit slug drift between item and catalog.
- **Variant Create button** enables when only an override name is typed (previously required a brand or the click did nothing). Button label now reflects which name will actually be created.
- **"All" mode search results** render with full name, brand, barcode, and thumbnail. Previously showed only the source label with blank content due to a field-shape mismatch in the merged list.
- **External OFF / USDA search results** render at full opacity. The out-of-stock signal for local pantry rows was leaking to external rows.
- **Split-chip pills (OFF, USDA)** light up as one unit on hover and active state instead of just the half the cursor is over; text sizes match the non-split chips.
- **Recipe save no longer wipes `ingredients` / `steps` / `tags` / `tools`** from a stale mobile client. Server-side empty-guards refuse an incoming empty value on a field that already has content. Legitimate deletes still work via the per-item delete flows.

### Changed

- **Pantry source-chip (OFF / USDA / All) is now a filter, not an append.** With an active query, picking one of these hides the local pantry list and shows only that source's external results. Local pantry stays visible when the Pantry chip is picked or when the query is empty.
- **Grid / list view toggle** hides when the pantry list itself is hidden (external source chip with active query). The toggle has nothing to act on in that state.

### Security

- No new dependencies. `npm audit` reports 0 vulnerabilities.

---

## [1.1.3] - 2026-08-08

### Fixed

- **Phone-taken cook diary photos now sync across every device.** Photos attached from the phone used to save to Capacitor's private filesystem and store a `_capacitor_file_` URL that only worked on the exact device (and install) that took the picture — every other device saw a broken image. Uploads now go server-first in native connected mode, storing a portable `/uploads/<file>` URL that every device can render. Offline photo-taking still works — the photo saves locally when there's no network, and gets promoted to a portable server URL on the next successful sync. Existing broken entries auto-heal on the next sync too: if the underlying file still exists on any connected device, it re-uploads and rewrites the URL; if the file is gone from all installs, the URL clears and a subtle placeholder shows in the photos view instead of a broken-image glyph.
- **Pull-to-refresh no longer triggers mid-page.** The top-of-scroll check missed pages that used a nested scroll container (recipe view, editor pages), causing a downward swipe anywhere on those pages to fire a sync. Now walks up from the touched element to find the actual scrolling container and only fires when THAT container is at the top.
- **Settings sidebar duplicate labels + i18n key deduplication.** The Food Sources sidebar label was rendering twice, and the Settings i18n file had a small number of duplicate `settings.*` stubs.

### Changed

- **AI model picker refreshed.** Added Google **Gemini 3.x** and OpenAI **GPT-5.6** to the model presets. (Claude Opus 5 and Claude Fable 5 were already added in v1.1.2.)

### Internal

- Ported LiftTrace's i18n CI check (duplicate-key + unresolved-code-reference detection).
- Docker workflow: dropped the semver-tag trigger that was firing a spurious failed run on every release tag push.

---

## [1.1.2] - 2026-08-05

### Added

- **Docker Hub mirror.** Images now publish to both `ghcr.io/traceapps/cooktrace` (primary) and `traceapps/cooktrace` on [Docker Hub](https://hub.docker.com/r/traceapps/cooktrace). Identical multi-arch tag set on both registries; workflow simplified to publish only `:latest` (main pushes) and `:dev` (dev pushes) — semver family tags and per-commit `:sha-*` tags are intentionally not emitted (historical versions live on the Releases page).
- **AI provider model picker: Claude Opus 5 and Claude Fable 5** now selectable under Settings → Trace → Model (alongside the existing Claude Opus 4.8 option). Opus 5 is the current Opus flagship; Fable 5 is Anthropic's most capable widely released model.

### Changed

- **Open Food Facts barcode lookup moved to the current v3 endpoint.** OFF officially deprecated the v0 and v2 product endpoints in favor of `/api/v3/`. Product schema is unchanged (all the same fields), only the envelope status shape differs (v3 returns `"success"` vs v0/v2's `1`). CookTrace now accepts both so mirror hits and live v3 hits are treated the same. Text search continues on search-a-licious (already current-canonical). Parallel to NutriTrace's #133 migration; both apps are now on the two endpoints OFF actively recommends.
- **Micronutrient units display as `mcg` instead of `µg`** (Vitamin A / Vitamin D / Vitamin K / Folate (B9) / Vitamin B12). Same unit (microgram), consumer-friendlier spelling used by supplement labels, prescriptions, and the FDA. Keeps parity with NutriTrace's #137 fix and avoids the CSS uppercase transform edge case where `µg` case-maps to `Μg` (Greek Capital Mu) and can visually read as `MG`. No data change.
- **Default host port in the reference `docker-compose.yml` bumped from `3000` to `3003`.** Family sequence is now NutriTrace `3001`, LiftTrace `3002`, CookTrace `3003`, all off the very-common `:3000`. **Existing installs are not affected** — the container-side port is unchanged (still `3001` internally), so any existing compose file's `3000:3001` mapping keeps working. Only new copy-paste installs get the new default.

### Fixed

- **Silent ntfy push-notification failure for every user with ntfy configured.** `fetch()` requires HTTP header values to be Latin-1 (ByteString); the hardcoded `CookTrace — ` prefix contained a U+2014 em-dash and silently threw `Cannot convert argument to a ByteString` on every ntfy send since v1.1.0, dropping all notifications for anyone using ntfy. Added `_encodeHeaderValue()` which RFC 2047-encodes the Title header when non-Latin-1 characters are present; ntfy decodes this format natively per their [docs](https://docs.ntfy.sh/publish/#e-mail-style-headers). Titles arrive intact (em-dash + emoji preserved) instead of dropping the entire notification. Credit: @clifmo (PR #35).

### Security

- **undici** bumped 7.19.0 → 7.29.0 — closes [GHSA-9m3f-h34x-vv7c](https://github.com/advisories/GHSA-9m3f-h34x-vv7c) (cross-user info disclosure + parse-time crash via degenerate private cache directives, HIGH) plus four MEDIUM CVEs (retry-interceptor response desync, cookie attribute injection, Cache-Control directive info disclosure via whitespace, CRLF injection via blob-type).
- **fast-uri** bumped 3.0.1 → 3.1.5 — closes [GHSA-7p8r-x3mc-p8w7](https://github.com/advisories/GHSA-7p8r-x3mc-p8w7) (host confusion via backslash authority introducer, HIGH).
- **nanoid** bumped to 3.3.17 — closes [GHSA-2v37-7h3g-55p8](https://github.com/advisories/GHSA-2v37-7h3g-55p8) (infinite loop when custom generator size is zero, HIGH).

---

## [1.1.1] - 2026-08-03

### Fixed

- **Server-connection banner no longer covers the phone's notification bar.** The red "server unreachable" banner sat edge-to-edge at viewport top:0, which on Android slid it up over the status bar / clock / hamburger. Now floats as a rounded card below the status bar and the app's compact header, matching NutriTrace.

---

## [1.1.0] - 2026-08-02

> **⚠ Upgrade note.** The Android app identifier change (`app.cooktrace.local`, see "Changed" below) invalidates the WebView's cached auth cookie. Server-connected Android users will need to re-enter their server URL and sign back in once after upgrading; standalone Android users lose their theme / accent / display prefs but keep all recipe, pantry, diary, and shopping data (that lives in local SQLite, unaffected). PWA / browser users are not affected.

### Added

- **Pantry page: configurable default search source.** New setting under **Settings → Food Sources → Pantry Search → Default Search Source** picks which chip the Pantry page opens with (options: All, My Pantry, OFF, USDA, filtered to whatever external sources are enabled). Existing users keep the current default (My Pantry); anyone who prefers all-sources fan-out on every visit can switch to All and it sticks across sessions + devices. Ported from NutriTrace #128.
- **Pull-to-refresh sync (Android).** In native server mode, swipe down from the top of any page to trigger a manual sync. Matches NutriTrace's behavior for family consistency.
- **Smart connection banner.** When sync fails, the banner explains what actually went wrong (no network vs cellular-only vs server unreachable vs HTTP error) with a Retry button, instead of a generic "sync error". Structured classification via `describeConnectionIssue` mirrors NT.
- **Cloud icon in hamburger menu goes red on server disconnect.** Previously only lit up when the OS reported offline; now also triggers on server-side outages and cellular-vs-LAN routing mismatches, matching NT's behavior.
- **Optional email on the "Create Admin Account" form.** Shows up only when SMTP is configured via environment variables (`SMTP_HOST`/`SMTP_USER`/etc. in docker-compose), so we know the server can actually reach that address at that point. Stored on the admin's user record for password-reset and invite emails later.
- **In-app updates.** New Settings → Updates panel checks GitHub Releases for a newer version and, on Android, downloads the signed APK and hands off to the system installer via FileProvider. One primary button drives the whole flow (Check Now → Download & Install → Downloading X%). Skip This Version link when an update's available. Collapsible "What's new" panel below the button renders the release notes inline (markdown) with a "View on GitHub" link. Silent shade notification when the OS notification permission is granted; top-of-app banner as fallback when permission's denied. Opt-in Stable or Dev channels. Same shared TraceApps signing key means Android upgrades in place with no reinstall.
- **Accent-tinted browser chrome.** The browser tab bar / address strip now picks up your current accent color via `<meta name="theme-color">`. Running CookTrace alongside NutriTrace / LiftTrace? Pick a distinct accent per install and the tabs read as visually different at a glance. Favicon stays the branded CookTrace mark.

### Changed

- **Bitwarden / password managers now show a real app identifier instead of "localhost" (Android).** The Android app used to serve its WebView from `https://localhost/`, so autofill entries saved through Bitwarden / 1Password / etc. showed up as "localhost" — indistinguishable from any other localhost app. CookTrace now identifies itself as `app.cooktrace.local`, which reads clearly in autofill dialogs and in your saved-credentials list. **One-time upgrade cost:** the origin change orphans locally cached web-only state, so on first launch after upgrading you'll need to re-enter your server URL + log in again (server-connected users), and your theme / accent / display prefs will reset to defaults (standalone users). **Your recipe, pantry, and shopping data is unaffected** — that lives in a local SQLite database that's separate from the WebView.
- **SMTP "Username" field relabeled to "Email or Username".** Most SMTP providers want the full email as the username; label change removes the guesswork.

- **Full i18n retrofit across the app.** Every hardcoded UI string has been extracted into `src/i18n/en.json` and reads via `svelte-i18n`. Covers Settings (main page + Backup, Notifications, ServerConnection, Auth, ImportFromNT, Email, Trace, UserManagement, Kitchens, Import, Federation, Nutrition), Pantry (PantryItemSheet + PantryEditor + Pantry + PantryView), Recipes (Recipes + RecipeEditor + RecipeView + CookbookView + PublicRecipe + import/comment/cook dialogs + NutritionFacts), core routes (CookDiary, Shopping, NativeSetup, Login, Wizard, Profile, Manage), manage tables (Cookbooks, Units, Pantry/Recipe Categories, Taxonomy), Trace AI, and shared UI (BarcodeScanner, TimePicker, CookHeatmap, ImagePicker, IconPicker, timer pills, Sidebar). ~460 new keys added, Weblate-ready. Chicago-style title case for labels/buttons/headings, sentence case for body prose / errors / placeholders / toasts. Uses paired `<key>_desc` sibling keys and column-aligned values (Fathom-inspired conventions carried across the TraceApps family) so translators get inline context.

### Fixed

- **OFF country filter works again + expanded country list.** The Pantry's Open Food Facts country filter was being passed to search-a-licious with the wrong query shape (`countries_tags_en=<slug>`), so selecting Norway or any non-World option silently had no effect. Fixed by using search-a-licious's native inline Lucene syntax (`q=<text> +countries_tags:"en:<slug>"`). While in there: expanded the picker from 15 → 30 countries, alphabetized, and added Argentina, Austria, Belgium, Chile, Denmark, Finland, Ireland, Netherlands, New Zealand, Norway, Poland, Portugal, Singapore, South Africa, South Korea, Sweden, Switzerland. Same fix ported from NutriTrace's #131 (@JacosVerksted), adapted to search-a-licious.
- **App icon no longer shows a white halo.** The bundled icon PNGs had ~15px of solid white padding baked into their corners. On tinted browser chrome the halo was visible around the tab favicon; in-app the icon looked framed. Corners now clear cleanly. Icon URLs also cache-busted with the app version so shipped icon fixes actually take effect without users needing to clear their browser cache.
- **Create Admin form password field no longer crushed** (parity with NT #122). The password input on the Enable User Management form was rendering as a colored sliver because of a flex-layout bug. Password + Confirm now sit symmetrically side-by-side, each with its own eye toggle sharing show/hide state.

---

## [1.0.3] - 2026-07-28

### Fixed

- **Backups, SMTP config, and other admin panels now work in single-user mode.** With User Management turned off, `POST /api/full-backup`, `PUT /api/app-config`, `POST /api/app-config/test-email`, `POST /api/off-local/refresh`, and `GET /api/updates/server-status` all returned 403 "Admin only", even though CookTrace's own frontend correctly identifies the sole owner as effectively-admin. `requireAdmin` middleware now passes through when User Management is off, mirroring `requireAuth`. Fourteen previously-broken admin routes come back to life. LiftTrace already had this fix; parity restored.

---

## [1.0.2] - 2026-07-28

### Added

- **Unified docs site** at [traceapps.github.io/docs/](https://traceapps.github.io/docs/) covering CookTrace, LiftTrace, and NutriTrace in one place. Docker install, OIDC recipes for Authentik / Keycloak / Pocket-ID / Authelia / Google / Auth0, Trace AI setup for every provider, mobile install, backups, troubleshooting, and full per-app feature guides.
- **Documentation badge** in the README hero pointing at the new docs section, plus a transparent-background logo and a jump strip near the top.
- **GPT-5.6 chat parameter support.** When the configured OpenAI model is GPT-5.6 or newer, requests use `max_completion_tokens` + `reasoning_effort` instead of the legacy `max_tokens` shape. Older models are unaffected.

### Fixed

- **Backup JSON export was silently missing 12 tables.** `user_settings`, `ai_chat_history`, `recipe_categories`, `recipe_comments`, `pantry_categories`, `custom_units`, `disabled_units`, `cookbooks`, `recipe_cookbook_links`, `recipe_shares`, `cookbook_shares`, and `kitchens` + `kitchen_members` were not captured by the portable JSON export. Restore now brings everything the ZIP contains.
- **Kitchen-share restore ordering bug.** Restoring a backup nulled out `via_kitchen_id` on every kitchen-fanned share because `kitchens` restored after `recipe_shares` / `cookbook_shares`, triggering the `ON DELETE SET NULL` cascade on the just-inserted rows. Kitchens are now restored first, provenance survives.
- **Gemini AI default bumped** to `gemini-2.5-flash` (was `gemini-1.5-flash`, which Google is retiring). Saved configs that still point at any retired 1.5 / 2.0 ID auto-remap server-side so requests never 404 against a dead endpoint.
- **oai-compat vision requests** (LiteLLM, LM Studio, LocalAI, vLLM) now work end-to-end. Image content is normalized to OpenAI wire shape at the proxy boundary, so strict-schema endpoints stop rejecting requests that mix the internal `{type:'image', dataUrl}` shape with OpenAI's `{type:'image_url', image_url}` shape.
- **README env-var defaults corrected.** `IMPORT_ZIP_MAX_MB` and `BACKUP_UPLOAD_MAX_MB` were misdocumented as `256` and `1024`; both actually default to `512`.

### Changed

- **README restructured** from 491 to 185 lines using a headline-features + docs-links pattern. Deep feature explanations moved to the docs site.
- **Welcome-on-registration email removed** for parity with LiftTrace and NutriTrace. Invited users already received the invite email; self-registered users no longer receive a redundant confirmation. Password reset, invites, and weekly summaries still send.
- **Hybrid dev-release model documented in DEPLOY.md.** Rolling `dev-latest` remains the primary tester channel; occasional milestone `v<version>-dev.N` pre-releases exist for anyone who wants to pin a specific build.

---

## [1.0.1] - 2026-07-25

### Added

- **Origin-country flag on OFF search results in Pantry.** Each Open
  Food Facts result now shows a small flag emoji next to the food name
  when OFF has origin data for it (from `origins_tags`, falling back
  to `manufacturing_places_tags`). Lets you see at a glance whether
  that "olive oil" is Italian, Greek, or Spanish without opening the
  entry. Countries OFF doesn't have origin data for show no flag
  rather than a misleading placeholder.
- **Data-completeness indicator on OFF search results in Pantry.**
  Small colored dot next to each OFF row: green when the entry has
  most nutriment fields filled in, orange for partial, grey for
  sparse. Long-press or hover shows the exact percentage.
- **USDA data-type badge on USDA search results in Pantry.** Small
  color-coded label next to each USDA row (Foundation / SR Legacy /
  Survey / Branded / Experimental) so you can favor curated Foundation
  entries over manufacturer-submitted branded ones for common
  ingredients.
- **Per-source tier filter dropdowns on Pantry search.** A caret next
  to the OFF and USDA source chips opens a checkbox panel to narrow
  results by tier. Defaults to all tiers active; a small dot on the
  source chip signals when a subset is applied. Filter is client-side
  (no extra API calls) and also applies in All-mode and multi-source
  mode.
- **All-mode Pantry search.** New "All" chip fans out to Pantry + OFF
  + USDA in parallel with per-row source badges, so you can compare
  local matches against external DBs in one list.
- **Long-press to combine sources on Pantry search.** Long-press any
  external source chip to pin it alongside another — results become a
  merged multi-source view with per-row source badges (same fan-out as
  All-mode, but limited to your pinned set). Long-press an
  already-pinned chip to remove it. Regular tap exits multi mode back
  to single-source.
- **"Custom…" option on the Model dropdown for Claude, OpenAI, and
  Gemini.** Enter any model ID the vendor supports without waiting for
  the preset list to catch up. Same behavior the OpenAI Compatible
  provider has always had.
- **Retirement remap for retired Gemini models.** Saved selections of
  `gemini-1.5-*` or `gemini-2.0-*` (both retired by Google) are
  quietly upgraded to the current default at request time.
- **SSO-only mode via environment variable.** Set
  `OIDC_ENABLE_EMAIL_PASSWORD_LOGIN=0` (or `false` / `no`) at boot to
  disable password login server-wide, so users must sign in via an
  OIDC provider. Locks the corresponding admin UI toggle with an
  env-lock note. Mirrors the pattern across the TraceApps family
  (asked for on LT #16).
- **Settings search covers new territory:** auto-share, send test,
  cookbook sharing.

### Changed

- **OFF search results in Pantry are now sorted by data quality within
  each fetched page.** Entries with images and more complete nutrition
  data surface higher than sparse ones. OFF's server-side relevance
  still picks the initial batch; the re-rank runs within the batch to
  reduce the "many near-identical variants" search noise.
- **USDA search results in Pantry are now sorted by data-type tier
  within each fetched page.** Foundation and SR Legacy entries surface
  above the millions of Branded entries that would otherwise dominate
  common searches like "chicken" or "milk".
- **Claude model presets refreshed.** Sonnet bumped to Sonnet 5, Opus
  4.8 added as a "smartest" tier option, older Sonnet 4.6 removed.

### Fixed

- **AI Assistant section in Settings would not expand.** The Trace
  settings component ran an initialization block that referenced a
  Svelte `$:` reactive variable before Svelte had a chance to run the
  reactive declaration, throwing `TypeError: Cannot read properties of
  undefined (reading 'includes')` at mount time. That crash left the
  parent `openSections` state half-applied, so tapping the
  section-toggle looked like nothing happened. Fixed by inlining the
  lookup so no reactive dependency is required at init.
- **OIDC sign-in now works on Android first-install for OIDC-only
  servers.** NativeSetup previously required a username + password to
  submit, blocking users on Authentik / Keycloak / Authelia-backed
  servers with password login disabled. The setup form is now a
  two-step flow: enter server URL → app fetches `/api/auth/status` →
  renders whichever auth methods the server actually supports
  (password fields only when enabled, OIDC provider buttons with logos
  when configured, both when both).
- **OIDC callbacks no longer fail on the first attempt** with a
  spurious `callback_failed`. openid-client v5's default 3.5 s
  outgoing HTTP timeout was tight enough that cold token-exchange
  requests to slower IdPs would sometimes time out. Bumped to 10
  seconds.

### Security

- **fast-uri bumped to 3.1.4** (GHSA-4c8g-83qw-93j6, high). ReDoS in
  URI parsing.
- **brace-expansion bumped to 5.0.8** (GHSA-mh99-v99m-4gvg, high). DoS
  via unbounded expansion length.
- **body-parser bumped to 2.3.0** (GHSA-v422-hmwv-36x6, low). DoS when
  an invalid `limit` value silently disables size enforcement.

---

## [1.0.0] - 2026-07-18

Retiring `-rc.N`. This release and every future one uses strict semver
(PATCH for fixes, MINOR for features, MAJOR for breaking). Docker
images now publish under multiple tags (`:1.0.0`, `:1.0`, `:1`,
`:latest`, `:dev`). Existing rc.N image tags stay live indefinitely.

### Added

- **Multi-Tag Docker Publishing.** `:1.0.0` exact, `:1.0` for
  auto-patch, `:1` for auto-minor, `:latest` for absolute latest.
- **`:dev` Docker Tag.** Rolling image built from the `dev` branch.
  Not recommended for production.
- **Send Test Email Dialog.** Settings → Email → Send Test now asks
  where to send the test, pre-filled with your account email.
- **Public Contributor Docs.** New `ARCHITECTURE.md` and `ROADMAP.md`
  at the repo root.

### Changed

- **Retired the `-rc.N` suffix.** CookTrace now follows strict semver.
- **Send Test actually sends an email.** Was verifying SMTP handshake
  only; now sends a branded HTML email so you get end-to-end proof.
- **Email section moved under Admin** (matches NutriTrace and
  LiftTrace).
- **Password field uses a Change button** when the server has a
  stored value, instead of showing fake dots.

### Fixed

- **Recipes on the Android app showed the first-connect date instead
  of the real creation date.** Existing libraries heal on the next
  sync after upgrade.
- **Email settings blank on the Android app.** SMTP form now loads
  from the server correctly on Android server-connected mode.
- **Trace AI chef hat clipped at the top of the FAB.**

### Security

- **adm-zip 0.5.x → 0.6.0** (CVE-2026-39244, high). Crafted ZIP file
  could trigger a 4GB memory allocation during full-backup restore.

---

## [1.0.0-rc.5] - 2026-07-13

### Added

- **Auto-Share with a Kitchen.** Turn on Auto-Share Your Recipes
  in any Kitchen and every recipe you own (past and future) is
  shared with current members automatically. New members who
  join later pick up existing members' recipes too. Great for
  household setups where everyone should see the same library
  without having to share each recipe by hand.
- **Shared Recipes Tab.** A dedicated Shared tab sits between
  Recipes and Cookbooks and lists every recipe others have
  shared with you, directly or via a Kitchen. Each card shows
  a chip for which Kitchen the grant came through, plus a count
  badge on the tab itself.
- **Blend Shared Recipes into Main List (Optional).** Toggle
  under Settings → Cooking. Off by default. On to see your own
  and shared recipes together in the main Recipes tab.
- **Cookbook Sharing.** Share a cookbook with specific users or
  a whole Kitchen. Shared cookbooks appear alongside your own
  with a Shared chip. Recipes inside a shared cookbook that you
  haven't been granted individually appear as a locked
  placeholder, so cookbook access can't be used to bypass
  recipe permissions.
- **Cookbooks Can Hold Shared Recipes.** Previously you could
  only add your own recipes to your cookbooks. Now anything
  someone else has shared with you can be organized into your
  cookbooks the same way.

### Changed

- **Leaving a Kitchen Leaves Your Contributions Behind.** If
  you leave or are removed from a Kitchen, recipes and
  cookbooks you shared into it stay with the remaining members.
  Only incoming grants (things others shared with you via that
  Kitchen) are revoked.

### Fixed

- **Trace AI panel raw keys.** A duplicate `trace` block in the
  English translation file was silently dropped by the JSON
  parser, so several AI-panel labels rendered as their raw key
  (e.g. `trace.panel_sub`). Merged and de-duped.

---

## [1.0.0-rc.4] - 2026-07-10

### Added

- **AI Base URL support in env-locked mode.** Self-hosters who run
  their LLM on a private Docker network (Ollama, LM Studio,
  LocalAI, or any OpenAI-compatible endpoint) can now proxy Trace
  chat through the server via `AI_BASE_URL`. Previously the
  OpenAI-compatible flow ran client-only, meaning the browser had
  to reach the LLM directly, awkward when the LLM lives on a
  private network the browser can't see. `AI_PROVIDER=oai-compat`
  plus `AI_BASE_URL=http://ollama:11434` in `.env` now works
  end-to-end.

### Fixed

- **Kitchens created on the PWA now appear on the Android app.**
  Same class of bug also affected the pending invites list, users
  list, share peers, session config, and the Mealie / Tandoor /
  Paprika ZIP import — all silently returned empty on Android in
  server-connected mode because the local API layer was catching
  those calls before they could reach the server.
- **Pending invites populate correctly.** The User Management
  section's data-load hook was orphaned, so opening Settings →
  Users showed empty state even when invites had been created.
  Fires on section open now.
- **Full-backup restore no longer silently drops recipe columns.**
  Restore was using hardcoded INSERT column lists — any column
  added by later ALTER migrations (`rest_minutes`, `total_minutes`,
  `category_id`, `share_token`, `video_url`) would silently vanish
  on restore. Now schema-driven so future ALTER TABLE additions
  are automatically covered.

---

## [1.0.0-rc.3] - 2026-07-05

### Added

- **Shopping List Aisle Grouping.** The list can now group by aisle
  in addition to by recipe or flat. Every pantry category picks up
  an optional Default Aisle label (Produce, Dairy, Bakery, whatever
  your store calls it); anything added to the shopping list from a
  linked pantry row inherits that aisle automatically. A chip row
  at the top of the list toggles between By Aisle, By Recipe, and
  Flat. The choice sticks per user across devices.
- **Change Aisle Per Item.** Long-press a shopping row and pick a
  known aisle from a chip list or type a fresh label. Custom aisles
  work as their own groups without any pantry-category setup, write
  "Freezer" once and it becomes a group.
- **Drag to Reorder Shopping Items.** Grab a row's handle to
  reorder within a group. Cross-group drops in By Aisle mode
  reassign the moved item's aisle to match where you dropped it,
  so shuffling the list is the same gesture as reclassifying an
  item.
- **Hide Checked Items Toggle.** New Shopping List section under
  Settings → Cooking. Choose Sink to Bottom (default; items stay
  visible so you can uncheck by mistake) or Hide (items disappear
  from view with a one-tap "Show N Checked" toggle in the status
  bar).
- **AI Scan Label for Pantry Nutrition.** Take a photo of a
  nutrition label from the pantry item editor and Trace extracts
  name, brand, serving size, and every nutrient it can read.
  Complementary to the existing barcode scanner: barcode looks up
  Open Food Facts for name-brand products, label scan handles
  store-brand jars, homemade batches, and imports OFF doesn't
  cover. Requires an AI provider configured in Settings.
- **Per-Row Edit on Shopping Rows.** Long-press any row for Edit,
  Change Aisle, or Delete. Edit opens a modal for name, quantity,
  and unit so refining items after add is a two-tap loop.

### Changed

- **Simplified Shopping Quick-Add.** The primary add row is now
  name plus optional qty plus a labeled Add pill, matching Google
  Keep, Bring!, AnyList, and OurGroceries. Unit moved to the
  per-row Edit modal so a "milk, eggs, bread" sweep is
  name-tap-Add-repeat, not three fields per item. The Add pill
  carries a real text label so it's visible in portrait at every
  phone size.
- **Consolidated Bulk-Add into a + Menu.** The header shrinks to
  two buttons: Share and a single + button. Tapping + opens an
  action sheet with Add from Recipe and Add from Planned Cooks,
  each with a proper label instead of a bare icon.
- **"Add from Meal Plan" Renamed to "Add from Planned Cooks".**
  Matches the Diary's language everywhere else (Plan a Cook,
  Planned tag).
- **Recipe Editor Ingredient Rows on Mobile.** The three per-row
  action buttons (link to pantry, section divider, delete) collapse
  behind a single kebab menu on small screens so the ingredient
  name field has room to read. Adding a note is one tap in the
  kebab; the note appears on a second inline row. Small indicator
  icons on the row signal what's stashed behind the menu. Desktop
  layout is unchanged.
- **Multi-Select on Pantry and Recipes.** Enter selection mode from
  the long-press menu on any item. The header title flips to "N
  Selected" and the top-right buttons become trash + cancel on
  Pantry, or trash + add-to-cookbook + cancel on Recipes. Matches
  NutriTrace's pattern. Replaces the old floating action pill.
- **Recipe Editor Landscape on Phone.** Ingredients and Steps stay
  stacked when a phone rotates to landscape. The two-column view
  only kicks in on tablet-landscape widths and up, so the fields
  no longer get crushed on the pivot.

### Fixed

- Cook Mode reliably keeps the screen awake on Android. The Web
  Wake Lock path silently stopped working on some Android WebView
  versions; the Android app now uses the native `KeepAwake`
  plugin. PWA continues to use the Web Wake Lock API.
- Cook photos taken during a diary log render immediately on the
  Diary Photos tab. Older photos still render via a backstop
  conversion.
- Bulk-add from a recipe or planned cook populates each row's
  aisle from the linked pantry item's category, so items land
  pre-grouped instead of piling into Uncategorized.
- Long-pressing a Shopping row no longer lets you drag it while
  the action menu is open. The finger-hold that opened the menu
  was still feeding pointer moves into the reorder tracker.
- Cancel out of Pantry multi-select no longer leaves an invisible
  layer blocking taps until reload.
- The Shopping quick-add box no longer freezes the app on mobile
  when the pantry has hundreds of items. The suggestion list is
  now capped so Android WebView doesn't try to render every pantry
  row at once.

### Security

- **Dependency Security Updates.** Bumped `multer` 1.4.5-lts.1 →
  2.2.0 (patches three high-severity DoS CVEs on the LTS line),
  `nodemailer` 8.0.7 → 9.0.3 (patches five CVEs including a TLS
  OAuth certificate-validation bypass and CRLF header injection),
  and `vite` 7.3.3 → 7.3.6 (dev-only, patches a `server.fs.deny`
  bypass on Windows). Package overrides pull `esbuild` forward to
  ^0.25.0 to clear a dev-server CORS advisory nested under
  svelte-i18n. Clears every actionable Dependabot alert. No
  user-facing changes; self-hosters running Docker just need to
  pull the new image.

---

## [1.0.0-rc.2] - 2026-07-02

### Added

- **Pantry Variants.** A pantry row can now carry brand-specific
  rows underneath it. Recipes link to the parent (Whole Milk); each
  variant (Greenwise, Publix) has its own barcode, photo, stock,
  and expiration date. Add Variant with inline suggestions: type
  a brand and existing pantry items surface as tap-to-attach chips.
  Delete of a parent with variants asks whether to keep the variants
  as standalone items (default, safer) or remove them together.
- **Recipe Nutrition Source on the Parent.** A generic pantry item
  can either use its own nutrition numbers (default) or pull from
  one of its variants, so recipe math reflects the label of the
  product you actually cook with.
- **Pantry Expiration Dates.** Every pantry row gains an Expires On
  field with an in-sheet calendar picker. Amber pill on cards for
  anything expiring within two weeks, red for past. Expiring Soon
  filter chip surfaces the whole set in one tap. Variant expiries
  surface as chips inside the parent sheet's Variants list.
- **Expiration Digest Notification.** Once-a-day roll-up covering
  everything expiring within a chosen window (1 / 3 / 5 / 7 / 14
  days), delivered at a chosen time. Push goes out through Apprise,
  Gotify, or ntfy plus the local device channel. Past-expiry items
  always included regardless of window. Settings → Notifications →
  Reminders → Expiration Digest.
- **Rest Time Field on Recipes.** Any hands-off period, bread rise,
  meat rest, dough chill, marinate, soak, ferment. Left blank stays
  hidden on the recipe view; set adds a Rest meta pill next to Prep
  and Cook. Rolls into the auto-calculated Total Time below.
- **Total Time Manual Override.** Optional field in the recipe
  editor. Leave blank and the app auto-calculates from prep + cook
  + rest; set a value and it wins. Placeholder shows the auto-calc
  live so you see the fallback before overriding.
- **Clear Link on the Category Picker.** A small Clear link appears
  in the pantry item's Category label when a category is set,
  wiping the selection in one tap.
- **New Preserves Recipe Category.** Jams, pickles, curds,
  chutneys, ferments, canning recipes, none of which fit cleanly
  under Sauce, Bread, or Dessert. Added to the default seeded
  chapter list with a berry / pomegranate color that reads clearly
  distinct from Bread. Existing accounts keep their category list
  untouched; only fresh installs get the new default automatically
  (add it in Settings → Recipe Categories if you want it on an
  existing account).
- **Animated Variant Expand and Collapse.** Chevron rotates
  smoothly on the parent card, variant cards drop in from above
  with a spring easing on expand, slide back up on collapse.
  Honors OS-level reduce-motion preferences.
- **Import Cookbook.** A single multi-recipe PDF (a whole cookbook,
  a printed booklet, a folder of scanned recipe pages) can now
  import as multiple recipes in one pass. The AI parser splits the
  file into individual recipes, previews each, you pick which to
  save. (Issue #2 phase 3)
- **Bulk File Import.** Pick a folder or a ZIP archive of recipe
  files and import everything in one go. Per-file preview and
  dedup before commit. (Issue #2 phase 2)
- **Hybrid File Import.** PDF, RTF, TXT, and Markdown files import
  through a heuristic parser first (fast, no AI cost); the AI
  parser catches anything the heuristic can't structure. Both
  paths land in the same preview + edit flow.
- **Batch URL Import.** Paste a list of recipe URLs and import them
  all in one pass. Scanned PDFs and image-only pages route through
  an AI vision fallback so they parse instead of failing silently.
- **Use Camera Shortcut in File Import.** Snap a photo of a
  handwritten recipe card or a printed page directly from the
  import dialog, alongside the file picker.
- **Swedish Translation.** Contributed by @olsson82 via PR #3.
  Switch in Settings → Regional & Units → Language. Coverage is
  what @olsson82 translated at PR time: primarily the auth flows
  (Login, Register, Reset Password, Accept Invite, Profile),
  User Management, sidebar labels, and a couple of common UI
  components. The rest of the app went through an i18n
  instrumentation pass this release so a much larger set of
  strings (bottom nav, main-route titles, empty states, Settings
  section headers, Recipe view labels, Recipe editor fields,
  Pantry item sheet, Trace welcome) is now extractable and
  registered under English keys. Those newly-extracted keys
  fall through to English for Swedish users until a Swedish
  speaker translates them in a follow-up PR — we didn't want
  to put in-house wording into @olsson82's file. A pull request
  filling in the remaining sv.json entries is warmly welcome.
- **Language Picker.** Regional & Units gains a Language dropdown
  populated from the registered locale list, so Swedish (and any
  future translation) is actually reachable from the UI. The
  translation existed in PR #3, but the picker to select it was
  never wired.

### Changed

- **Animated Page Banners.** The illustrated SVG headers on
  Recipes, Pantry, Diary, Shopping, and Settings are retired in
  favor of four animated background styles picked in Settings →
  Appearance: Shimmer (subtle sweep, default), Drift (slow
  horizontal float), Pulse (color breathe), and Aurora (Northern
  Lights sweep). All four honor the OS's reduce-motion preference.
- **Import Menu Collapsed.** URL and File imports used to be two
  separate top-level entries; they now sit under a single Import
  entry that expands to show both sub-options. Same functionality,
  cleaner surface.
- **Password Rule Hints for Autofill.** Password inputs on the
  wizard, register, reset, and profile screens now declare their
  requirements via the `passwordrules` attribute, so iOS and
  Chrome autofill generate a password that actually passes CookTrace's
  8-plus-mixed-plus-symbol check instead of one that gets rejected.
- **Recipe Category Colors Tightened.** Snack, Sauce, and the new
  Preserves each moved off crowded hue bands so the chip row scans
  cleanly at a glance. Snack shifted from yellow to teal (was too
  close to Breakfast's amber), Sauce shifted from violet to indigo
  (was too close to Appetizer's purple), and Preserves sits at
  berry / pomegranate rather than rust (was too close to Bread).
  Existing accounts keep their current colors; only fresh installs
  get the new palette.
- **Recipe Times Show Hours and Minutes.** Every recipe-time display
  now reads in hours and minutes instead of raw minutes. A 75-minute
  recipe shows as `1h 15m` on list cards, detail view, cookbook
  cards, public share pages, the shareable card, and the
  file-import preview. The editor input still takes raw minutes.
- **Smart Pantry Search Under Variants.** Query the parent name and
  you get the parent card alone. Query only a variant's brand and
  you get that variant alone with a "Variant of Whole Milk"
  subtitle, no duplicate parent. Query both and the parent expands
  with the matching variant nested underneath.
- **Expires On Uses the In-Sheet Calendar Picker.** Matches every
  other date entry in the app instead of the browser's default
  `mm/dd/yyyy` widget.
- **Tandoor Imports: `waiting_time` Maps to Rest.** Tandoor's
  waiting_time is a hands-off signal by convention, so it lands in
  Rest Time instead of Cook Time. Working_time still maps to Prep.
  Cook stays null on Tandoor imports; the auto-calculated Total
  covers everything correctly.
- **Native Pantry Updates Only Write Fields the Payload Carries.**
  A stock toggle no longer rewrites brand, category, or FK columns
  as a side effect. Prevents unrelated data from getting nulled
  on partial edits.

### Fixed

- **Pantry Stock Toggle No Longer Crashes on Native.** The
  top-right quick-toggle on any pantry card threw "NOT NULL
  constraint failed: pantry_items.name" because the partial update
  was writing every column with undefined placeholders. Only
  present fields get written now.
- **Variant Relationships Survive Mobile Edits.** Setting Greenwise
  as a variant of Whole Milk on the PWA now stays set on the phone
  through unrelated stock toggles, quantity bumps, and brand edits.
  Was silently reverting because the sync order was push-then-pull,
  so a stale local row propagated back to the server before the
  server's fresher state pulled down. Order is pull-then-push now,
  and the server preserves FK columns via COALESCE when the client
  sends NULL.
- **`[object Object]` Category Pill on Mobile.** The category pill
  on the pantry sheet was rendering the raw category object rather
  than its name on Android. Native queries now join the category
  the same way the PWA server does.
- **Category Casing Mismatch Between PWA and Mobile.** "Dairy &
  eggs" on Android vs "Dairy & Eggs" on the PWA. The pill now
  reads the live category row instead of falling into a hardcoded
  slug-to-label map with older casing.
- **Dropdown Menus Close on Outside Scroll.** Combobox dropdowns
  portaled to the body layer were blocking wheel and touchmove
  events from reaching the sheet underneath, so scrolling the page
  while a dropdown was open did nothing. Outside scroll now closes
  the dropdown and lets the scroll through.
- **Confirm Dialogs Stack Correctly Over the Sheet.** "Remove from
  pantry?" and similar confirms were rendering behind the item's
  own edit surface, making the buttons invisible.
- **Native DB Init Survives Upgrades.** A pantry index creation
  ran against an old schema on first launch after an APK upgrade
  and blocked the whole database from initializing. Moved the
  index into the migration that adds the column so it runs after
  the ALTER.
- **Trace AI Provider Fields Are Read-Only After Save.** Once an
  AI provider config is saved in Settings → Trace, the API key
  and Base URL fields lock so you can't accidentally overwrite
  them by tapping through the form. Editing requires an explicit
  Change toggle. (Issue #5)
- **Animated Banner Sticky Pinning.** The animated header was
  picking up an explicit `position: sticky` that broke pinning on
  Recipes, Pantry, Diary, Shopping, and Settings. The redundant
  declaration is dropped and the sticky wrapper handles the
  pinning cleanly.
- **Recipe Editor Dropdowns Are Scrollable Again.** Opening the
  Category, Tags, or Kitchen Gear picker in the recipe editor was
  capping the list at eight items, so anything past the eighth
  entry could only be reached by typing to filter. The cap is
  removed so the whole catalog is browseable via the popover's
  own scroll.

---

## v1.0.0-rc.1 (2026-06-07)

First public release candidate. Brings the dev branch to feature
completeness and parity with the wider TraceApps family (NutriTrace,
LiftTrace), then layers polish, dependency upgrades, and the Android
local-mode build that lets CookTrace run standalone on a phone
without a server.

### Android app — standalone or server-connected
- **First-launch wizard** offers Use Locally (pure offline, on-device
  SQLite) or Connect to Server (URL + login). Mode is switchable later
  in Settings, with a merge dialog when bringing existing local data
  to a server for the first time.
- **Differential sync engine** with 30-second background timer +
  visibilitychange resume. Push pending writes, pull recent changes,
  surface real failure messages in the sync banner.
- **Offline image cache**: sync downloads every server image to the
  device so recipe / pantry / diary thumbnails render without a
  connection. Cache filenames are hashed so cross-product collisions
  on OpenFoodFacts URLs no longer overwrite each other.
- **Native barcode scanning** via ML Kit. Capacitor 8 base. Shared
  TraceApps release keystore so reinstalling between dev and release
  builds doesn't wipe local data.

### Recipe importers
- **Mealie**, **Tandoor**, **Paprika** export-zip importers with
  per-recipe selection, dedup, and category / tag carryover.
- **Mealie timeline import**: pulls cook-event history (with photos
  and notes), backdates recipe created_at to the original add date,
  matches cook events to your existing recipes.
- Drag-and-drop file picker, scan + commit two-step flow.

### NutriTrace federation
- **Smart View on OFF / Share to OFF dual button** in the pantry item
  editor. When the barcode already exists on Open Food Facts, the
  button switches to "View on OFF" and opens the product page; when
  it doesn't, the button uploads the local row and reports back with a
  verify status row ("Confirmed live on Open Food Facts" / "Submitted,
  may take a few minutes to appear").
- **Persistent Connected pill** in Settings → NutriTrace federation so
  you can see at a glance whether the integration is working without
  re-running the test.
- **OFF nutriment _modifier filter**: values OFF flags as algorithmic
  estimates (rather than label-derived facts) no longer get imported
  as real measured values.
- **UPC-A → EAN-13 canonical-form normalization** in the OFF lookup so
  12-digit scans hit the same product as their 13-digit equivalents.

### Trace AI assistant
- **Hold-to-record voice on the FAB** for hands-free Smart Log. Hold
  the FAB to start recording (haptic + beep), release to send to the
  AI, slide your finger >100px away to cancel mid-recording. Status
  pill above the FAB shows the gesture state ("Listening… Release to
  Send" / "✕ Release to Cancel").
- **Chat panel** now slides up as a full-width mobile bottom sheet
  with a drag handle, dimmed backdrop, and rounded top corners.
  Desktop keeps the floating-card layout, anchored bottom-right.
- **Always-visible Clear Chat button** in the panel header (was
  hidden when there were no messages).
- **In-chat mic button removed** for parity with NutriTrace and
  LiftTrace — voice now lives only on the FAB hold gesture.

### Nutrition Facts box
- **FDA-correct sodium placement**: sodium moves up into the macros
  block (between Cholesterol and Total Carbohydrate) where it belongs
  on a real food label, rather than sitting under Protein in its own
  rule.
- **Servings per recipe** line added above the Serving Size, matching
  the "Servings Per Container" pattern on packaging.
- **Per-serving grams when computable**: the Serving Size line shows
  `~85g` instead of `1 of 8` when every ingredient in the recipe
  resolves to a known weight or density. Otherwise it falls back to
  `1 of N` or `Per serving`.

### Pantry item editor (single unified surface)
- **Slide-up sheet** is now the single editor for every pantry-item
  flow (view, edit, create, barcode scan). The full-page editor is
  retired from the navigation surface.
- **Inline edit**: view-mode fields flip to inputs in place within the
  same two-column grid so the surface doesn't change shape.
- **Header actions** (Edit / Delete in view, Cancel / Save in edit)
  sit as icon buttons in the top right of the sheet, mirroring
  RecipeView's chrome pattern. Red Close + Delete + Cancel, green
  Save.
- **In Stock derives from quantity** — `quantity === 0` reads as out
  of stock, `null` or `> 0` reads as in stock. The explicit toggle
  was retired. Items you keep but never count (salt, oil) stay in
  stock without needing a number.

### Appearance + chrome
- **Trace Every Recipe — From Pantry to Plate**: new tagline across
  the README, sidebar, About card, Wizard welcome, and PWA manifest.
- **Gradient page-header banner** as a middle option between Animated
  and Off. New users land on Gradient as the default; existing users
  keep whatever they had.
- **Compact page header** when banners are off — saves ~40px on
  every page without the illustrated SVG.
- **"You're All Set" Wizard celebration** before landing on the
  Recipes tab — trophy icon + confetti, ~1.8s beat. Honors
  prefers-reduced-motion.
- **Title case sweep** across UI chrome: relative times ("3 Days
  Ago"), heatmap stats ("117 Cooks · 80 Active Days"), recipe header
  ("Last Cooked", "Cooked N Times"), nutrition box ("Servings Per
  Recipe").
- **Native number-input spinner buttons hidden** globally — every
  number input across the app renders without the up/down arrows.
- **40×40 page-header action buttons** standardized across routes to
  match the floating menu button. No more mixed 30/34/40 px sizing.

### Scheduled backups
- **Auto-backup**: schedule full backups daily, weekly, or monthly on
  the server side, plus a local-mode equivalent on Android. Optional
  retention window auto-prunes older snapshots.
- **Backup error toasts** when the list fetch fails (was a silent
  empty list).

### OIDC SSO
- **RP-initiated logout** on PWA and Android — signing out of
  CookTrace also signs you out of the identity provider when the
  provider supports the end-session endpoint.

### Dependency upgrades
- **Svelte 4 → 5** with the `runes: false` + `compatibility.componentApi: 4`
  compat shim. Same component API, smaller runtime.
- **Vite 5 → 7** + **vite-plugin-pwa 0.19 → 1.3**.
- **Express 4 → 5** with the new `path-to-regexp` v8 wildcard syntax.
- **bcryptjs 2 → 3** (ESM).
- **nodemailer 8.0.3 → 8.0.7**.

### Diagnostics
- **Image cache URL hashing** — fixes a collision bug where two
  OpenFoodFacts products whose URLs end with the same filename
  (`front_en.4.400.jpg`) would overwrite each other in the local
  cache and display each other's pictures.
- **Log + crash file share via Directory.Cache** so the receiving app
  (Drive, Files, Solid Explorer) actually gets the file contents
  instead of the share-intent's title text.

## v0.11.0-beta.1 (2026-05-11)

Polish and power pass across every primary surface. Diary, Recipes,
Pantry, Shopping, Manage, and the share flow all picked up real
features without changing the underlying shape of the app.

### Diary v2
- **Meal-type slots** on planned and logged cooks (breakfast, lunch,
  dinner, snack) with a chip picker in the planner and the log dialog
- **Per-cook rating** separate from the recipe's overall rating, so
  one bad attempt doesn't drag down a five-star recipe
- **Stats card** at the top with This Week, Current Streak, Longest
  Streak, and Most Cooked This Month. Current-streak has a grace
  window so today not being cooked yet doesn't reset the run
- **Cook activity heatmap**: GitHub-style contribution graph over
  the last year, sized to fill the card on desktop and horizontally
  scrollable on phones. Click a cell to jump the Month view there
- **Photos view**: chronological tile grid of every cook photo, with
  rating and multi-photo indicators. The lightbox pages between
  siblings on multi-photo cooks
- **Filter by recipe**: chip and picker apply across List, Month,
  and Photos. Dedicated empty state when the filter has no matches
  in the visible range
- **Dashboard layout on wide screens**: heatmap and stats card go
  side-by-side at 1280px and above instead of stacking, freeing
  screen room for the actual entries

### Sharing
- **Recipe card** moved from a server-rendered URL to a client-side
  PNG attached to the share sheet. Works fully offline, every
  recipient gets a real image inline regardless of channel
- **Full recipe content** on the card (hero, title, ingredients,
  numbered steps) instead of a teaser image. Plain-text version
  rides along in the share text body so Mail, SMS, and iMessage
  carry the recipe too
- **Pagination for long recipes**: one PNG per page (about 1500px
  tall max) so nothing gets cut off, and the share sheet receives
  all pages when the platform supports multi-file sharing
- **Shopping list card**: same client-side aesthetic as the recipe
  card, plus a Share as Text option for plain clipboard / SMS use
- **Brand mark** in every share-card footer next to the wordmark
- **Recipe View share icon** in the header so you don't have to back
  out to the list and long-press to share what you're reading
- **Desktop multi-page download fix**: staggered downloads so
  Chromium delivers every page after the user approves the prompt

### Pantry
- **Expiration dates** UI on items: date picker in the editor, an
  amber or red banner on the list when anything is within seven
  days (or already past), and a per-card expiry pill
- **Recipe usage pill** ("Used in N") on every card, with the count
  computed via a single ingredient-scan pass
- **Sort menu** in the toolbar: A to Z, Last Updated, Most Used,
  Expires Soon. Non-default sorts flatten the category grouping
  so the order isn't fighting the structure

### Shopping
- **Add from Meal Plan** bulk-imports the ingredients from every
  planned cook in a date range. Dedupes by name and unit (summing
  quantities when both sides have one), honours the existing
  "only missing from pantry" filter
- **Share** action in the header with image or plain-text options

### Recipes
- **Bulk Add to Cookbook** from the multi-select toolbar so a batch
  of recipes lands in a cookbook in one operation

### Manage hub
- **Usage badges** on Recipe Categories, Pantry Categories, and
  Units (in addition to Tags and Kitchen Gear, which already had
  them). Mint pill when in use, dim border-only pill when zero,
  so stale taxonomies stand out
- **Material Symbols icon picker** for Pantry Categories: visual
  grid with search instead of typing icon names from memory
- **Drag-reorder** on Recipe and Pantry Categories matching the
  existing Cookbooks pattern

### Micro-interactions
- **Heart pop** on the recipe favorite toggle and **star pop** on
  per-cook ratings: small scale-up-and-settle keyframes that
  honour `prefers-reduced-motion`

## v0.10.0-beta.1 — first beta (2026-05-08)

First beta tag on the dev repo. Everything from the build-out plus
the polish phases (1–11) is shipped, end-to-end, and documented.
README is a complete tour. No public release repo yet.

### What landed since v0.1.0-dev
- **Importers** — URL scrape, paste/upload (txt, JSON, JSON-LD,
  schema.org), and Mealie / Tandoor / Paprika export-zip flows
- **NutriTrace federation** — proxy + Settings UI + connectivity test;
  ingredient food-link picker; cooked-recipe → NT diary log
- **Recipe view polish** — sticky search, sticky save bar in editor,
  drag-reorder for ingredients AND steps, step text markdown
  formatting, print stylesheet, recipe-card SVG share, route
  transitions, category color stripe along card edge
- **Pantry polish** — slide-up sheet with in-place edit, inline
  nutrient cards with FDA-style %DV, sub-sheet for linked recipes,
  inline cross-family unit converter (~250-entry density catalog),
  cookbook fraction typography
- **Recipe extras** — categories with color, comments (rich-text,
  bold/italic/lists), cookbooks collections, recipe sharing,
  kitchens, kitchen gear field
- **Trace AI** — persistent chat history per user with rate limiting,
  multi-provider config (OpenAI / Anthropic / Gemini / Ollama)
- **Backup audit** — full-backup now captures recipe_categories,
  recipe_comments, pantry_categories, custom_units, disabled_units,
  cookbooks, recipe_cookbook_links, recipe_shares, kitchens,
  kitchen_members in addition to core tables
- **i18n sweep** — 442-key en.json, zero missing keys

## v0.1.0-dev — full app build-out (2026-05-04)

CookTrace went from an empty shell to a feature-complete recipe app
across a single intensive day of dev work. Every tab is real, every
Slice 1–2 item is shipped, and Phases 3–6 of the roadmap are in.

### Recipes
- Full recipe model: name, description, hero image, **rating (★)**,
  **favorite (♥)**, **yield text** (e.g. "12 cookies"), prep / cook
  minutes, default servings, **scaling chips** (×0.5/×1/×2/×3) plus a
  custom serving input
- **Ingredient groups** — Mealie-style sections like "Sauce" or
  "Dough"; default is one unnamed group rendering as a flat list
- Steps support an **optional summary** rendering as "Step 1: Preheat
  Oven" when filled
- **FDA-style Nutrition Facts box** between Steps and Notes — full
  nutriment catalog (31 fields), sub-row indenting, %DV column,
  vitamins/minerals separated by a thick rule. Sodium ↔ salt
  auto-derives via the EU regulatory factor with a calculator-icon
  badge on the derived row
- **Cook history** list (date / notes / photo / edit / delete) below
  the box once you've cooked it at least once
- "I cooked this" opens a **Cook Log dialog** (date picker + notes +
  photo) rather than a one-click log
- **Cook Mode** — "Start cooking" button requests Screen Wake Lock,
  enlarges body text, persists ingredient + step checkboxes per
  recipe in localStorage so a stove interruption doesn't lose your
  place. Sticky banner with Reset Checks + Exit
- **Long-press / right-click** any recipe card → context menu: Open ·
  Favorite · Plan a cook · Add to shopping list · Duplicate · Share
  card · Delete

### Recipes list cards
- Hero image, favorite-heart overlay, 5-star rating row, time +
  serves + last-cooked + **pantry-match pill** (color-coded full /
  partial / none — counts ingredients you have in stock)
- Search, action-sheet "+" with four import paths (Manual · URL ·
  Paste/upload · Photo when Trace AI is configured)

### Pantry
- Real CRUD page replacing the stub: alphabetical list with in-stock
  toggle (optimistic), search, filter chips (All / In stock / Out),
  Add modal with name + quantity + unit (UnitPicker) + notes +
  optional image. 36×36 thumbnail in the list row.
- **Auto-populates from recipe saves** — every ingredient name you
  use in a recipe becomes a pantry row (case-insensitive dedup, "Flour"
  + "flour" share one entry). Recipe ingredient → `pantry_item_id`
  links happen server-side in a single transaction on save.
- "X / Y in pantry" pill on every recipe card, computed server-side
  from the user's in-stock set.

### Diary (Phase 3)
- Two views: **List** (60d back / 30d forward, grouped by date with
  Planned/Past separators) and **Month** (calendar grid with pill
  entries per day, today ringed in accent color)
- **Plan-a-cook** modal: date picker + searchable recipe picker → one
  click writes a `kind=planned` cook_diary row
- Each entry: clickable thumbnail navigates to the recipe; "Cooked"
  button on planned entries one-taps the conversion; delete on every row

### Shopping (Phase 4)
- Quick-add row at the top: name + quantity + UnitPicker + add
- Items grouped by aisle (Other pinned bottom), checkboxes per row
  with optimistic toggle + revert-on-error
- "X remaining · Y checked" status bar with bulk Clear-Checked action
- **"Add from recipe"** opens a modal with searchable recipe picker
  + "only add what's missing from pantry" toggle (default on). One
  tap pulls the missing ingredients onto the list with their quantity
  + unit + pantry_id link
- Empty state CTA points at the same flow

### URL recipe scraper (Phase 4)
- POST `/api/recipes/scrape` fetches any URL, parses
  schema.org/Recipe JSON-LD, normalises into our shape (handles @graph
  nesting, HowToSection trees, ISO 8601 durations, all standard
  nutrition fields, keyword splitting), then runs through the regular
  create flow so pantry-linking + sodium/salt derivation apply.
- SSRF-guarded: http(s)-only, blocks loopback + private IP ranges,
  8s timeout, 5MB cap, identifies as CookTrace via User-Agent.
- Wired into the "+" menu URL import dialog.

### Recipe-card share (Phase 6)
- GET `/api/recipes/:id/card.png` returns a server-rendered
  Pinterest-style 600×800 SVG (hero image with bottom-fade overlay,
  word-wrapped name, time/serves/yield subtitle, COOKTRACE
  watermark). Renders correctly in browsers, Slack, Discord, iMessage
  link previews. Wired into the long-press menu Share action via
  navigator.share / clipboard fallback.

### NutriTrace federation (Phase 5)
- Settings → "NutriTrace federation" section: URL + access-token
  fields, show/hide on the token, **Test** button (proxies through
  the server to NT `/api/auth/me`), enable toggle (gated on
  URL+token).
- `/api/nt/test`, `/api/nt/foods`, `/api/nt/log-meal` server proxy —
  bearer token never leaves the server.
- Foundation ready; auto-log-cooked-to-NT-diary + Pantry NT food
  picker land as consumer wiring tickets next.

### Trace AI assistant (Phase 5)
- Floating chat FAB on every page (gradient circle with the TraceFace
  mascot) — only renders when AI is enabled in Settings.
- Slide-up chat panel with conversation history, "thinking" dots,
  refresh-to-clear, multi-line input that submits on Enter.
- Settings → Trace Assistant: enable toggle, assistant name, provider
  dropdown (Claude / OpenAI / Gemini / OpenAI-compatible), API key
  with show/hide, custom base URL when "OpenAI-compat" is picked,
  model dropdown / freeform field, **Test** button. envLocks.ai
  disables the key field when AI is configured server-side via env
  vars.
- Server proxy at `/api/ai/chat` was already in place — Trace.svelte
  just calls it. API key never reaches the WebView.

### Ingredient unit picker
- Replaced the previous datalist with a full **UnitPicker** combobox.
  37 cooking units in 5 categories (Volume US, Volume Metric, Weight
  US, Weight Metric, Count / descriptive). Click opens for browse
  (shows everything regardless of saved value); type to switch into
  search mode and filter. Free-text fallback for splash / drizzle /
  to taste / etc. Custom units configurable via a `customUnits`
  setting (Setting UI to pick coming).

### Image picker (Slice 2D)
- `ImagePicker.svelte` — three buttons (Camera / Upload / URL), ghost
  styling, capped 420px-wide centered preview. Camera works on PWA
  via `getUserMedia` (in-page popup with capture button) and on
  Capacitor via `@capacitor/camera`. Wired into RecipeEditor,
  CookLogDialog, and Pantry edit modal.

### Settings (refactored to NT-uniform)
- Every section is now collapsible (chevron toggles, slide
  animation, closed by default). Header: accent-colored material
  icon in a rounded square.
- Theme is a `<select>` dropdown ("System default" / "Dark" /
  "Light"). Navigation style + measurement system also dropdowns.
- 12 named accent presets (Mint, Blue, Red, Purple, Orange, Teal,
  Pink, Yellow, Indigo, Lime, Rose, Cyan) plus a custom-color swatch
  with conic-gradient rainbow.
- **Custom color picker sheet** — live colored preview with hex
  readout, Hue slider, Saturation slider (gradient updates as
  hue/lightness change), Lightness slider, RGB inputs (R / G / B
  three-up), Hex input with color dot. All math copied verbatim from
  NutriTrace.
- New sections: **Nutrition** (visible-nutriments picker — checkbox
  per nutriment grouped by category, defaults / show-all buttons),
  **NutriTrace federation**, **Trace Assistant** (real config),
  **Notifications** (still placeholder for cook-day reminders).

### Internationalization
- **Energy unit** — independent setting (Calories / Kilojoules), not
  tied to measurement system. Most metric countries (UK / EU / Canada)
  still default to kcal; AU / NZ use kJ. Stored values always stay in
  kcal — switching is display-only (1 kcal = 4.184 kJ).
- **Wizard locale auto-detect** — `navigator.language` seeds the
  defaults: `en-AU` / `en-NZ` → kJ + metric, `en-US` → kcal + imperial,
  everyone else → kcal + metric. Fully overridable in Settings.
- **Trace AI prompt** — system prompt tells the assistant the user's
  preferred measurement system + energy unit so its responses come back
  in the right units on the first try (no "convert this for me"
  round-trip).

### Other
- `feedback_dev_versioning.md` honored — no version bump.
- `cheerio` added to server dependencies for the URL scraper.
- Banner: open stockpot with rising animated steam (no lid, no
  bubbles, no chef-hat).

## v0.1.0-dev.0 — Foundation fork (2026-05-03)

Initial CookTrace fork from NutriTrace v1.0.0-rc.14. Carries over the auth,
OIDC SSO, settings sync, sidebar/bottom-nav layout, Capacitor shell, and
Docker deploy stack. NutriTrace-specific food/diary/wellness/Fitbit/Garmin/
Withings/Mealie code stripped; CookTrace recipe/pantry/cook-diary/shopping
schema added (empty stubs in this version — feature work follows in Phase 1+).

This release is a runnable empty shell suitable for further development.
Nothing is end-user usable yet.
