# Running QUPETra on a Mac for the first time

**Before you start:** QUPETra is not on the internet yet. These steps run it on your own Mac. You
open it in your browser at `http://localhost:3100`, and nobody else can see it. All the data in it
is fictional: "Demo Bank" and its staff are invented.

- **Time:** 30 to 45 minutes the first time, mostly downloads. After that, starting it takes two
  commands and about a minute.
- **Mac:** Apple Silicon (M1, M2, M3, M4 or later) or Intel, on a recent version of macOS. At
  least 8 GB of memory (16 GB is better), about 6 GB of free disk space, an internet connection,
  and your Mac's login password (the installers ask for it).

The Arabic version of this guide is [GETTING-STARTED.ar.md](GETTING-STARTED.ar.md).

---

## Step 1: Install the software

### A) Docker Desktop

Docker runs the database and the other helper services inside "containers", so you don't have to
install them one by one.

1. Find out which chip your Mac has: click the Apple menu  (top-left corner of the screen), then
   **About This Mac**. The line **Chip** says "Apple M1", "Apple M2" and so on, or the line
   **Processor** says "Intel".
2. Open https://www.docker.com/products/docker-desktop/ and click **Download Docker Desktop**, then
   choose **Download for Mac – Apple Silicon** or **Download for Mac – Intel** to match your chip.
3. Open the downloaded file `Docker.dmg` (in your **Downloads** folder). In the window that
   appears, drag the **Docker** icon onto the **Applications** folder.
4. Open Docker: press **⌘ Space**, type `Docker`, and press **Return**. If macOS asks whether you
   want to open an app downloaded from the internet, click **Open**.
5. Accept the service agreement. When asked, choose **Use recommended settings** and enter your
   Mac's password. If it asks you to sign in or create an account, click **Skip**: you don't need
   one.
6. Wait until the bottom-left corner of the Docker window shows **Engine running**, with a green
   dot. A whale icon also appears in the menu bar at the top of the screen.

> **License:** Docker Desktop is free for personal use, education, and small businesses (fewer
> than 250 employees and less than US$10 million in annual revenue). Larger companies need a paid
> subscription. Free alternatives exist (for example Colima); ask if you need that route.

### B) Node.js 22

Node.js runs QUPETra itself.

1. Open https://nodejs.org/en/download
2. In the version list, choose the version that starts with **v22** and says **LTS**. Choose
   **macOS** as the platform.
3. Click **macOS Installer (.pkg)** to download it.
4. Open the downloaded `.pkg` file and click **Continue**, **Continue**, **Agree** and **Install**.
   Enter your Mac's password when asked, then click **Close**.

### C) pnpm

pnpm downloads the libraries QUPETra uses. You install it with one command in Step 3.

---

## Step 2: Download QUPETra

1. Click this link. Your browser downloads a ZIP file:
   https://github.com/mohaya-com/website/archive/refs/heads/claude/tender-gates-h4nu11.zip
2. Open **Finder**, then **Downloads**:
   - In **Safari** the ZIP is usually unzipped for you, and you see a folder named
     `website-claude-tender-gates-h4nu11`.
   - In **Chrome** you see the file `website-claude-tender-gates-h4nu11.zip`. Double-click it to
     unzip it into that folder.
3. Move the folder into your home folder: in Finder press **⇧⌘H** (Shift-Command-H) to open your
   home folder in a new window, then drag `website-claude-tender-gates-h4nu11` from Downloads into
   it. (Keeping it out of Downloads avoids macOS asking Terminal for permission to read that
   folder.)
4. Inside `website-claude-tender-gates-h4nu11` there is a folder named **`Murshid`** (QUPETra's
   code name). That is the folder you work in for every step that follows.

---

## Step 3: Open Terminal in the Murshid folder

1. Open the **Terminal** app: press **⌘ Space**, type `Terminal`, and press **Return**.
2. Type `cd` followed by a space (don't press Return yet). Then drag the **`Murshid`** folder from
   Finder and drop it into the Terminal window: its path appears after `cd `. Now press
   **Return**.

   If you put the folder in your home folder as in Step 2, you can type this instead:

   ```
   cd ~/website-claude-tender-gates-h4nu11/Murshid
   ```

3. Check that you are in the right place:

   ```
   ls
   ```

   You should see names such as `README.md`, `package.json`, `apps`, `docs` and
   `docker-compose.yml`.

**Check the software** (type each command, then press Return):

```
node -v
docker -v
docker compose version
```

The first should print a number starting with `v22`, the next two Docker's version numbers.

**Install pnpm:**

```
sudo npm install -g pnpm@10
```

Terminal asks for your Mac's password. Nothing appears on screen while you type it, not even dots.
That is normal: type it and press Return.

Then check it:

```
pnpm -v
```

It should print a number starting with `10`. If it says `command not found`, quit Terminal
(**⌘Q**), open it again, and go back to the start of this step.

---

## Step 4: Create the settings file

```
cp .env.example .env
```

This prints nothing, which means it worked. The default values are fine for trying QUPETra on your
Mac, so you don't need to change anything. Never use these values on a shared server or in a real
environment.

(The file is called `.env`. Finder hides files whose names start with a dot; press **⇧⌘.**
(Shift-Command-period) in Finder to show or hide them.)

You don't need an AI key: the advisor and the other AI features use a built-in demo engine, and
the screens say so.

---

## Step 5: Start the database and the helper services

Make sure Docker Desktop is open and shows **Engine running**, then:

```
docker compose up -d
```

The first time, this downloads about 800 MB, so it can take a few minutes. It ends with lines
for `postgres`, `redis` and `mailpit`, each marked `Started`.

To check:

```
docker compose ps
```

You should see three rows, `postgres`, `redis` and `mailpit`, each with `Up` in its STATUS column.
They also appear in Docker Desktop under **Containers**.

---

## Step 6: Download the program's libraries

```
pnpm install
```

The first time this takes a few minutes. It ends with a line that starts with `Done in`. Before
that you may see a box that mentions `Ignored build scripts`: this is expected. Ignore it, and
don't run the command it suggests.

---

## Step 7: Prepare the database and fill it with demo data

```
pnpm db:bootstrap
```

The last line should be:

```
Bootstrapped roles (murshid_owner, murshid_app, murshid_platform) and databases (murshid, murshid_shadow).
```

Then:

```
pnpm db:reset
```

This takes about a minute and a half and prints many lines, some starting with `{"level":30`. If
you see a line with `injected failure`, don't worry: it is on purpose, so that the integrations
history has an example of a failed sync. It ends with a list that starts with:

```
Demo sign-ins (password from SEED_PASSWORD): 46. Examples:
```

---

## Step 8: Start QUPETra

```
pnpm dev
```

Wait for a line containing `✓ Ready`. **Leave this Terminal window open** for as long as you use
QUPETra: closing it stops the program. New lines keep appearing in it from work that runs in the
background, which is normal.

If you need to type other commands while QUPETra runs, open a new Terminal tab with **⌘T**. It
opens in the same folder; check with `pwd`, which should end in `/Murshid`.

---

## Step 9: Open QUPETra in your browser and sign in

1. Open Safari or Chrome and type in the address bar: **http://localhost:3100**

   Type `localhost` exactly. The address `127.0.0.1:3100` opens the page but sign-in fails with
   "Invalid origin".
2. The page «تسجيل الدخول إلى كيوبترا» ("Sign in to QUPETra") appears. In this mode the first visit
   to each page takes 5 to 10 seconds; after that it is fast.
3. Enter:
   - Email: `fahad.alqahtani@demobank.example`
   - Password: `Murshid-demo-2026!` (including the exclamation mark at the end)
4. Click **تسجيل الدخول** (Sign in). If Safari offers to save the password, click **Not Now**.
5. The dashboard opens with a greeting such as «صباح الخير، فهد» ("Good morning, Fahad") or
   «مساء الخير، فهد» ("Good evening, Fahad"). A yellow strip at the top says it is a demo
   environment.

**Other accounts** (all use the same password):

| Person | Email | What they see |
|---|---|---|
| Tenant Admin | `fahad.alqahtani@demobank.example` | The dashboard, and the admin pages: users, roles, integrations |
| CIO | `abdullah.alharbi@demobank.example` | The interface in English, and approvals |
| Chief Compliance Officer (CCO) | `khalid.aldosari@demobank.example` | Reports, regulatory watch, peer benchmarking |
| PMO | `reem.alzahrani@demobank.example` | Goals, roadmaps, tasks, and the AI advisor |
| Internal auditor | `hessa.aldawsari@demobank.example` | Reads everything, changes nothing |
| Executor | `lama.alsubaie@demobank.example` | Her tasks, evidence uploads, the self-service portal |
| Service desk | `mona.alhajri@demobank.example` | Incidents and service requests |
| External consultant | `layla.consultant@advisory.example` | Chooses one of two banks after signing in |
| Platform admin | `platform.admin@murshid.example` | Tenant management, in English |
| Admin of a new bank | `admin@sample-finance.example` | The setup wizard for Sample Finance (Step 12) |

- **To switch accounts:** click the round badge with the person's initials (for Fahad, «فق») at
  the top of the page, then **تسجيل الخروج** (Sign out). The badge is in the top-left corner in
  Arabic and the top-right corner in English.
- **To change the language:** the **English** / **العربية** button at the top of the page.

---

## Step 10: Try the two looks

QUPETra has two looks, and each user picks their own.

- **Classic** («كلاسيكي», the default): navy and gold, with the menu in a navy strip down the side
  of the page (the navy of the logo's background) and a photo of Riyadh at the top of the dashboard.
- **Motion** («حركة»): white and light, with large headings, a floating tab bar along the top, a
  moving strip of figures, and the dashboard laid out in numbered sections (01 to 05).

To switch:

1. Click the initials badge (for Fahad, «فق») at the top of the page.
2. Under **المظهر** (Appearance), choose **حركة** (Motion). The page redraws in the new look.
3. To go back, open the same menu and choose **كلاسيكي** (Classic).

Things to try:

- In Motion, the tab bar shows the main pages. The rest are under **المزيد** ("More") at the end
  of the bar.
- The choice is saved on the account. Sign out and back in, or open QUPETra in another browser, and
  it stays. Each person has their own: sign in as Reem and she is still in Classic.
- The sign-in page uses the look last chosen in that browser.
- Both looks work in English too: switch the language and look again.
- To see the phone layout in Chrome, press **⌥⌘I** (Option-Command-I), then **⇧⌘M**
  (Shift-Command-M), and pick a phone at the top of the page. Press ⌥⌘I again to close it.

---

## Step 11: A suggested tour (about 15 minutes)

Signed in as Fahad (Tenant Admin):

1. **Frameworks:** browse the IT governance framework (ITGF), its domains and controls.
2. **Maturity heat map:** each control's level against its target.
3. **Tasks:** try the four views: board, list, timeline (Gantt) and calendar.
4. **IT service management:** incidents, changes, CAB meetings and service requests, with their
   KPIs.
5. **Peer benchmarking:** Demo Bank's level compared with fictional peer banks.

Then sign out and sign in as Reem (PMO) to try the **advisor**: ask a question about any control.
The answers come from the demo AI engine, which needs no key, and the screen says so.

Then sign in as Khalid (CCO), open **Reports**, and download the SAMA report as Excel or PDF.

**Email:** every message QUPETra sends (reminders, notifications) goes to a test mailbox at
**http://localhost:8025**, not to real email. Only messages from things that happen after you
started QUPETra arrive there.

**Integrations (ServiceNow, Jira, Teams, Outlook):** these work against local imitations. Open a
second Terminal tab with **⌘T** (it opens in the `Murshid` folder) and run:

```
pnpm mock:integrations
```

Leave it running. Then, as Fahad, open **Admin → Integrations** and click **Test connection**,
then **Sync now**, on ServiceNow or Jira.

The full demo script, role by role, is in [DEMO.md](DEMO.md).

---

## Step 12: Try the setup wizard (about 10 minutes)

Sample Finance is a demo organization that starts like a new customer that hasn't set QUPETra up
yet.

1. Sign out, and sign in as `admin@sample-finance.example` with the same password. Instead of the
   dashboard, **إعداد كيوبترا** (Set up QUPETra) opens, with six steps.
2. **الأطر** (Frameworks): choose **إطار حوكمة تقنية المعلومات** (the IT Governance Framework).
   Its card has a **الإصدار** (Version) list; the newest is selected. The other frameworks, such
   as cybersecurity and business continuity, show **بانتظار النص الرسمي** (Waiting for the
   official text): you can choose them, and they fill in once their official packs are imported.
   Then **التالي** (Next).
3. **الفرق** (Teams): a team and an owner for each domain. **فريق جديد** (New team) creates one.
4. **المستندات** (Documents): in **دفعة واحدة** (All at once), choose several files; QUPETra
   suggests a control and a type for each, and you check them before saving. In **مجالًا مجالًا**
   (Domain by domain) you see what each domain and control needs; click **ما المطلوب** (What is
   needed) under a document to see the maturity criteria it counts towards and general guidance
   on what it should contain.
5. **النواقص** (Gaps), then **الإدخال اليدوي** (Manual entry: a link, a record in another system,
   or «does not apply» with a reason), then **الإسناد** (Assign): one task per control with gaps,
   for a team or a person, with a due date.
6. Click **أنهِ الإعداد وانتقل إلى لوحة المعلومات** (Finish and go to the dashboard).

Every step starts with a **توصيات كيوبترا** (QUPETra recommends) panel, worked out from what you have
recorded so far. These are suggestions, not regulatory text. **أكمل لاحقًا** (Continue later) opens
the dashboard; Administration → **إعداد كيوبترا** brings you back. To run the wizard from the start
again, reset the demo data with `pnpm db:reset`.

---

## Stopping and starting again

**To stop:** in the window running `pnpm dev`, press **Control-C** (the Control key, not
Command). If `pnpm mock:integrations` is running in another tab, press Control-C there too. Then:

```
docker compose stop
```

You can then quit Docker Desktop: click the whale icon in the menu bar, then **Quit Docker
Desktop**.

**To start again later:**

1. Open Docker Desktop and wait for **Engine running**.
2. Open Terminal and go to the folder, as in Step 3:

   ```
   cd ~/website-claude-tender-gates-h4nu11/Murshid
   ```

3. Run:

   ```
   docker compose up -d
   pnpm dev
   ```

4. Open http://localhost:3100.

Don't repeat Steps 4, 6 and 7. After restarting your Mac, Docker doesn't start by itself unless
you turn on **Start Docker Desktop when you sign in to your computer** in Docker's settings
(gear icon → General).

**To put the demo data back as it was:** stop `pnpm dev` with Control-C, then:

```
pnpm db:reset
pnpm dev
```

## Getting a newer version

1. Stop QUPETra (Control-C, then `docker compose stop`).
2. Rename the old folder, for example to `website-old`, so the new download doesn't mix with it.
3. Download and move the new ZIP as in Step 2, then open Terminal in its `Murshid` folder as in
   Step 3. Check that the prompt ends in `Murshid %`: the folder around it holds a different project.
4. Run Steps 4 to 8 again: `cp .env.example .env`, `docker compose up -d`, `pnpm install`,
   `pnpm db:bootstrap`, `pnpm db:reset` and `pnpm dev`. Downloads are much faster the second
   time.

`pnpm db:reset` replaces the demo data, so anything you added yourself is gone. When the new
version works, you can delete the old folder.

## Removing everything

1. Stop QUPETra as above. In the `Murshid` folder, run `docker compose down -v`, which deletes the
   containers and the database.
2. Delete the `website-claude-tender-gates-h4nu11` folder.
3. If you no longer need them: drag Docker from **Applications** to the Trash, and remove pnpm with
   `sudo npm uninstall -g pnpm`.

---

## If something goes wrong

| What you see | What to do |
|---|---|
| `zsh: command not found: docker`, or `Cannot connect to the Docker daemon` | Docker Desktop isn't open. Open it, wait for **Engine running**, and run the command again. |
| `zsh: command not found: node` or `pnpm` | Quit Terminal (⌘Q) and open it again. If it persists, reinstall that program (Step 1 or Step 3). |
| `EACCES` or `permission denied` while installing pnpm | Use the command with `sudo` from Step 3. |
| `Command "dev" not found`, `Command "db:bootstrap" not found`, or `ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL` | You are in the outer folder (`website-claude-tender-gates-h4nu11`), which holds a different project. Run `docker compose down` there in case you started its services by mistake, then `cd Murshid`, and repeat from Step 4. The prompt should end in `Murshid %`. |
| `no such file or directory` after `cd`, or `ls` doesn't show `package.json` | You are in the wrong folder. Drag the `Murshid` folder itself into Terminal, not the folder around it. |
| `Operation not permitted`, or macOS asks whether Terminal may access Downloads | Click **Allow**, or move the folder to your home folder as in Step 2. |
| `ports are not available`, `port is already allocated`, `address already in use`, or `Port 3100 is in use` | Another program uses one of the ports (5433, 6380, 1025, 8025, 3100, 4010). Often it is an earlier `pnpm dev` still open in another Terminal window: press Control-C there. To find the program, run `lsof -nP -iTCP:3100 -sTCP:LISTEN` (with the port from the message). |
| `ECONNREFUSED 127.0.0.1:5433` | The database isn't running. Run `docker compose up -d`. |
| `Invalid origin` when signing in | Use **http://localhost:3100**, not `127.0.0.1`. |
| Sign-in rejects the password | Copy it exactly: `Murshid-demo-2026!`. After 5 wrong attempts an account is locked for 15 minutes: wait, or use another account. More than 10 sign-ins in a minute from the same Mac are refused: wait a minute. |
| Every account is refused, or pages show errors, after a restart or a long break | Docker or the database stopped. Open Docker Desktop, run `docker compose up -d`, then stop `pnpm dev` with Control-C and start it again. |
| The first visit to a page is slow | Normal in this mode: the program prepares each page the first time only. |
| `pnpm install` stops with a network error | Check your internet connection and run it again. |

If you get stuck at a step, send a screenshot of the Terminal window (**⇧⌘4**, then drag around
it) and I will tell you how to fix it.
