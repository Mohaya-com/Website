# QuPetra on one server

This guide puts QuPetra at `https://app.qupetra.com`, on one rented Linux server, next to the
company website at `https://qupetra.com`. The website stays where it is and doesn't change: its
hosting (cPanel) serves plain pages and can't run this system. You don't need experience with
servers. Copy the commands one at a time and compare what you see. Allow about an hour.

> **For demos and pilots only.** Real bank data must stay in Saudi Arabia, and one server has no
> spare if it fails. Don't put a bank's real data here. A bank's production installation runs in
> the bank's own data centre or a cloud region in the Kingdom, and follows [INSTALL.md](INSTALL.md).

Replace `203.0.113.10` below with your server's address, and `app.qupetra.com` if you use another
name.

## 1. Rent a server

Any provider will do. Ask for:

- Ubuntu 24.04 LTS, 64-bit (x86-64)
- 4 vCPU, 8 GB of memory, 80 GB of SSD disk or more
- a public IPv4 address that doesn't change

If the provider has a firewall page, allow incoming TCP ports 22, 80 and 443, and nothing else. If
your office or home has a fixed internet address, allow port 22 from that address only.

The provider gives you the server's **IP address** and a way to sign in: a password or an SSH key.

## 2. Point app.qupetra.com to the server

1. Sign in to cPanel, the control panel of the website's hosting.
2. Open **Zone Editor** and choose **Manage** next to `qupetra.com`.
3. Choose **Add Record** and fill in:
   - Name: `app` (cPanel may complete it to `app.qupetra.com.`)
   - Type: `A`
   - Record (address): your server's IP address
4. Save. Don't change the other records: they run the website and the email.
5. Don't add an `AAAA` (IPv6) record for `app`.

If cPanel has no Zone Editor, or the record has no effect after a few hours, the domain's DNS is
managed elsewhere. Add the same record at the company where the domain was bought.

After 5 to 60 minutes, check from your own computer (PowerShell on Windows, Terminal on a Mac):

```
nslookup app.qupetra.com
```

You should see your server's IP address. Wait for it before step 6.

## 3. Connect to the server

On your own computer, in PowerShell or Terminal:

```
ssh root@203.0.113.10
```

The first time, answer `yes` to the question about the fingerprint. Then type the password
(nothing appears while you type) or let the SSH key sign you in. You should see a line that
ends with `#`. From here on, every command runs on the server.

Some providers give you the user `ubuntu` instead of `root`. Then connect with
`ssh ubuntu@203.0.113.10` and run this once each time you connect:

```
sudo -i
```

### Close the door to password guessing

Anyone on the internet can try passwords on port 22, and whoever gets in has everything. Sign in
with a key instead. If the provider already gave you a key, skip to the check below.

Open a **second** window on your own computer and make a key. Press Enter at each question; if it
says the file already exists, answer `n` and use the key you have:

```
ssh-keygen -t ed25519
```

Copy it to the server. On a Mac:

```
ssh-copy-id root@203.0.113.10
```

On Windows, in PowerShell:

```
type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh root@203.0.113.10 "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys"
```

With the user `ubuntu`, write `ubuntu@` in place of `root@` in both.

**Check**, still on your own computer: connect again. It must let you in **without asking for the
server's password**. If it asks, don't go on: copy the key again.

```
ssh root@203.0.113.10
```

Keep the first window open until the end of this part. On the server, turn password sign-in off:

```
printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\n' > /etc/ssh/sshd_config.d/00-qupetra.conf
```

```
systemctl restart ssh
```

```
sshd -T | grep -i passwordauthentication
```

You should see `passwordauthentication no`. Now open one more window and connect once more, to be
sure. If you can't, use the first window to undo it: `rm /etc/ssh/sshd_config.d/00-qupetra.conf`
and `systemctl restart ssh`.

Keep a copy of the key file (`id_ed25519`, in the `.ssh` folder of your computer) in your password
manager: without it, only the provider's console gets you in.

## 4. Install Docker

Docker runs the system's parts. These commands install it from Docker's official repository.

```
apt-get update
```

```
apt-get install -y ca-certificates curl git
```

```
install -m 0755 -d /etc/apt/keyrings
```

```
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
```

```
chmod a+r /etc/apt/keyrings/docker.asc
```

The next one is a single long line:

```
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
```

The `install`, `curl`, `chmod` and `echo` commands print nothing when they work.

```
apt-get update
```

You should see a line with `download.docker.com`.

```
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

```
docker run --rm hello-world
```

You should see `Hello from Docker!`.

## 5. Get the system

```
git clone --branch claude/tender-gates-h4nu11 https://github.com/Mohaya-com/Website.git /opt/qupetra
```

You should see `Receiving objects: 100%`. If it says `Remote branch … not found`, the work has moved
to the main version: use the same command without `--branch claude/tender-gates-h4nu11`.

```
cd /opt/qupetra/Murshid/deploy/single-server
```

Every command below runs in this folder. When you connect again another day, go to it first with
the same command.

```
./setup.sh
```

It asks for the domain (`app.qupetra.com`) and your email address, which Let's Encrypt, the
certificate authority, gets with each certificate request. You should see `Done.` and the server's own
address next to the domain. The script writes random passwords into a file called `.env`. Running
it again doesn't change them.

Wrong domain or email? Run `nano .env`, correct `APP_DOMAIN`, `ACME_EMAIL` and `MAIL_FROM`, and save
with Ctrl+O, Enter, Ctrl+X. If the system is already started, then run `docker compose up -d`.

**Save a copy of `.env` now.** Without it, your data can't be fully used again. Show it:

```
cat .env
```

Copy the text into your password manager. Never send it by email or chat. Save a fresh copy after
every later change to `.env`.

## 6. Start

```
docker compose up -d --build
```

The first time takes 10 to 20 minutes, mostly downloads. You should end with lines that say
`Started`.

```
docker compose ps
```

You should see `caddy`, `postgres`, `redis`, `web` and `worker`, each with `healthy`. If one says
`starting`, wait a minute and run it again.

```
curl https://app.qupetra.com/api/health/ready
```

You should see `{"status":"ok"`. If you see `curl: (35)`, the certificate isn't ready: wait a minute
and try again. If it stays, see the certificate row [at the end](#when-something-goes-wrong).

Open `https://app.qupetra.com` in your browser: you should see
the sign-in page, and no certificate warning. Nobody can sign in until the next step.

## 7. Choose: the demo, or your own organisation

One server holds one or the other. Don't mix them.

### Option A: the demo

Fills the system with the fictional Demo Bank: invented people, tasks and a year of history.

```
./manage.sh demo
```

It takes one to three minutes. Keep this window open until it finishes. If the connection breaks
anyway, connect again, go to the folder and run the same command: it shows the rest. At the end you
see:

- the **password** of every demo person, made for this server;
- the **two-step key** for the demo's administrators and executives.

Write both down (the same command shows them again). To add the key to an authenticator app (Google
Authenticator, Microsoft Authenticator), choose "enter a setup key", type any name, and leave "time
based" selected.
Without the app, this shows the current code:

```
./manage.sh demo-code
```

Try `lama.alsubaie@demobank.example` (password only), then `abdullah.alharbi@demobank.example`,
the CIO (password and code). [DEMO.md](../DEMO.md) has a full tour; skip its "Start" part, which
is for developers.

**What is safe, and what to watch, with a demo on the internet:**

- The password written in this project's public files does not work here. Yours is random.
- Accounts with wide powers (platform administrator, organisation administrators, CIO, CRO and
  PMO) also need the two-step key. **Keep that key to yourself**: with the password, it opens
  everything on this server.
- All demo people share one password. Give it only to people you show the demo to. Anyone who has
  it can change the demo data, so never type real information into the demo. They can also change
  the password of that demo person, or add their own phone to it, and so lock you out of it.
- After a demo, or when the password got out, take access back. This gives every demo person the
  password from `.env` again, removes added phones and signs everybody out. The data stays:

  ```
  ./manage.sh demo-reset-access
  ```

  For a **new** password, first replace the value of `SEED_PASSWORD` in `.env` (`nano .env`) with 20
  random letters and digits. `SEED_TOTP_SECRET` in the same way gives a new two-step key.
- The demo people's email addresses are public. Somebody can block an account for 15 minutes by
  trying five wrong passwords. They can't get in that way.
- The password and the key are also in `.env`, as `SEED_PASSWORD` and `SEED_TOTP_SECRET` (the key
  is stored there in another form; `demo-code` reads it).

### Option B: your own, empty organisation

```
./manage.sh organisation
```

It asks for a short name, the organisation's name in Arabic and English, and the first
administrator's email and name. It shows your answers and creates nothing until you type `yes`:
check the email letter by letter. Then it shows the administrator's password **once**. Write it
down.

Made a mistake? Before you enter any data, start over with the commands under
[From demo to your own organisation](#from-demo-to-your-own-organisation).

**Sign in straight away** at `https://app.qupetra.com` with that email and password. The system
asks you to set up two-step verification with an authenticator app, and then opens the setup
wizard. Keep the backup codes it gives you: they let you in if you lose the phone.

### From demo to your own organisation

This **deletes everything in the system**. Make a backup first if you might want it back.

```
docker compose --profile backup down
```

```
docker volume rm qupetra_pgdata qupetra_evidence qupetra_redis
```

Then:

```
docker compose up -d
```

and choose again from step 7.

## 8. Turn on the daily backup

```
./manage.sh backup-on
```

You should see `The daily backup is on, at 02:30 Riyadh time`. The first backup is made within a
minute:

```
ls backups
```

You should see a folder such as `qupetra-2027-01-15-023000`. Backups older than 14 days are
deleted. `docker compose ps` shows `backup` as `unhealthy` when no backup has worked for more than
a day.

**Copy backups off the server.** If the server is lost, the backups on it are lost too. Once a
week, on **your own computer** (not in the server's window):

```
scp -r root@203.0.113.10:/opt/qupetra/Murshid/deploy/single-server/backups .
```

This makes or updates a folder called `backups` in the folder you are in. Run it from the same folder
every week.

If you connect as `ubuntu`, that command is refused. Do this instead. On the server:

```
cp -r backups /home/ubuntu/
```

```
chown -R ubuntu: /home/ubuntu/backups
```

On your own computer:

```
scp -r ubuntu@203.0.113.10:backups .
```

On the server again, remove the extra copy:

```
rm -r /home/ubuntu/backups
```

A backup holds all the data, readable by whoever has it. Keep it on an encrypted disk. The
passwords in `.env` are not in it: that is why you saved `.env` separately. `backup-on` has just
changed `.env`, so save a fresh copy of it in your password manager now.

To make a backup at any moment:

```
./manage.sh backup-now
```

## 9. Go back to a backup

See which there are:

```
ls backups
```

Then, with the name you choose:

```
./manage.sh restore qupetra-2027-01-15-023000
```

Type `yes`. The system stops for a few minutes, the backup is loaded and checked (every table,
every file and the audit trail), and only then put in place. You should see `OK: restored` and
`The system is starting with the restored data`. If a check fails, the system starts again with
the data it had.

Keep the window open. If the connection breaks, connect again, go to the folder, run
`docker compose up -d`, and start the restore again.

The previous data is kept on the disk. When you are sure you don't need it:

```
./manage.sh forget-old-data
```

**On a new server** (the old one is lost): do steps 1 to 4 and point the DNS record to the new
address. Run the first two commands of step 5, but **not** `./setup.sh`. Create `.env` with
`nano .env`, paste your saved copy and save it. Then protect it:

```
chmod 600 .env
```

Turn the daily backup off for now. Otherwise it would save the still empty system and delete the
older backups you need:

```
./manage.sh backup-off
```

From your own computer, in the folder that contains `backups`, copy the backups up:

```
scp -r backups root@203.0.113.10:/opt/qupetra/Murshid/deploy/single-server/
```

If you connect as `ubuntu`, use this instead:

```
scp -r backups ubuntu@203.0.113.10:
```

and then on the server, in the folder from step 5:

```
cp -r /home/ubuntu/backups .
```

```
rm -r /home/ubuntu/backups
```

Start the system as in step 6, then restore as above. When you have signed in and seen your data, turn
the daily backup on again:

```
./manage.sh backup-on
```

## 10. Update to a new version

```
./manage.sh backup-now
```

Write down the name after `Finished:`. Then ask which version you have now, and write that down too:

```
git rev-parse HEAD
```

Get the new version. You should see the changed files, or `Already up to date.`

```
git pull
```

Get security updates for the ready-made parts (Caddy, PostgreSQL, Redis):

```
docker compose pull --ignore-buildable
```

Build the new version. The old one keeps running meanwhile:

```
docker compose build --pull
```

Change the database. If this ends with an error, **stop here**: the old version still works for your
users, even if `docker compose ps` calls it `unhealthy`. Go to
[If an update fails](#if-an-update-fails).

```
docker compose run --rm --no-deps migrate
```

Switch to the new version. The system is unavailable for a minute:

```
docker compose up -d
```

```
docker compose restart caddy
```

```
docker compose ps
```

Everything should be `healthy` again.

### Once a month: security updates

Do this even when the system has no new version. First the ready-made parts and what the system is
built on:

```
docker compose pull --ignore-buildable
```

```
docker compose build --pull
```

```
docker compose up -d
```

Then the server's own updates, and a restart. The system comes back by itself:

```
apt-get update && apt-get upgrade -y
```

```
reboot
```

Now and then, remove old versions of the system from the disk:

```
docker image prune -f
```

### If an update fails

If `git pull` or `docker compose build` failed, nothing has changed for your users: the old version is
still running. Send the message to whoever looks after the system.

If `migrate` failed, or the new version doesn't work, go back. Put the version you wrote down in this
command:

```
git reset --hard THE_VERSION_YOU_WROTE_DOWN
```

```
docker compose build
```

Then put back the backup you made just before the update. What people entered after it is lost. This
also starts the old version:

```
./manage.sh restore THE_BACKUP_YOU_JUST_MADE
```

```
docker compose restart caddy
```

```
docker compose ps
```

Everything should be `healthy`. Don't update again until the problem is solved.

## Settings you may want later

Edit `.env` with `nano .env`, save with Ctrl+O, Enter, Ctrl+X, then:

```
docker compose up -d
```

Save a fresh copy of `.env` in your password manager after every change.

- **Email.** Until `SMTP_HOST` is filled in, the system works but sends no email. You can use a
  mailbox from cPanel: create one (for example `no-reply@qupetra.com`), open **Connect Devices**
  next to it, and copy its outgoing server and port. With port 465 set `SMTP_SECURE=true`; with
  587 set `false`. Put the password between single quotes and set `MAIL_FROM` to the same mailbox.
- **AI.** The demo uses a built-in imitation that sends nothing out. A real organisation starts
  with AI off. `ANTHROPIC_API_KEY` is a paid service, and it sends text outside this server.
- **Backup time.** `BACKUP_TIME` (Riyadh time) and `BACKUP_KEEP_DAYS`.

## When something goes wrong

These show the last messages of each part:

```
docker compose logs --tail 50 web
```

```
docker compose logs --tail 50 caddy
```

| What you see | What to do |
| --- | --- |
| `Permission denied` or `Docker is not running, or you are not root` | Run `sudo -i`, then go back to the folder (step 5). For `scp`, see "If you connect as `ubuntu`" in step 8. |
| `no configuration file provided: not found` or `./manage.sh: No such file or directory` | You are in the wrong folder. Run `cd /opt/qupetra/Murshid/deploy/single-server`. |
| `required variable … is missing` or `run ./setup.sh first` | `.env` is missing. On a new server run `./setup.sh`; otherwise put your saved copy back. |
| `this server already has QuPetra data, but .env is missing` | Put your saved copy of `.env` back. New passwords wouldn't open the old data. |
| The browser can't find the site | The DNS record isn't there yet or has another address. Repeat the check in step 2. |
| The browser can't connect, or warns about the certificate, or `curl: (35)` stays | Look at the `caddy` messages. Usually the DNS record was added after the start, or the provider's firewall blocks port 80 or 443. Fix it, then run `docker compose restart caddy`. If the domain has a `CAA` record in the Zone Editor, it must allow `letsencrypt.org`. |
| `address already in use` or `port is already allocated` | Another program uses port 80 or 443. See which: `ss -ltnp`. For Apache: `systemctl disable --now apache2`. For nginx: `systemctl disable --now nginx`. Then run `docker compose up -d`. |
| A part is missing from `docker compose ps` | Run `docker compose up -d`. |
| `502`, or a page that doesn't load, just after a start | Wait a minute. If it stays, look at the `web` messages. |
| `migrate` … `didn't complete successfully` | Run `docker compose logs migrate`. If you changed a password in `.env`, put the old one back. After an update, see [If an update fails](#if-an-update-fails). |
| `git pull` says `no such ref was fetched` | The version you follow has moved to the main one. Run `git fetch origin`, then `git checkout main`, then `git pull`. |
| `An earlier run was interrupted, so the demo is incomplete` | Start over: [From demo to your own organisation](#from-demo-to-your-own-organisation), then `./manage.sh demo`. |
| The build stops with `Killed` or exit code 137 | The server has too little memory. Use one with 8 GB. |
| "Too many failed attempts" at sign-in | Wait 15 minutes. |
| The administrator's password is lost | See the command below the table. |
| Someone lost the phone with the authenticator app | A backup code works in place of the six digits. Without one, run `./manage.sh reset-two-step owner@acme.example` with their email. They sign in with their password and set up the new phone straight away. |
| `no space left on device` | Run `docker image prune -f` and `docker builder prune -f`, and copy old backups away. |
| `backup` is `unhealthy` | Run `docker compose logs --tail 50 backup`. |

To give an organisation's administrator a new password, fill in the same short name, names and
email as the first time. Check the spelling: another short name or email creates a new one. The new
password is shown once:

```
docker compose run --rm provision --tenant acme --name-ar "شركة أكمي" --name-en "Acme Company" --admin-email owner@acme.example --admin-name "Sara Owner" --reset-passwords
```

## How it is built

For whoever looks after it technically. Everything is in `deploy/single-server/`.

- `compose.yml` runs Caddy, web, worker, PostgreSQL 16 with pgvector and Redis. Only Caddy
  publishes ports (80 and 443, IPv4). The database and Redis are on a network without internet
  access. Docker publishes ports past `ufw`, so `ufw` rules don't apply to 80 and 443.
- web and worker get only the `murshid_app` and `murshid_platform` database roles. The superuser
  and owner passwords go to the one-shot jobs, and the owner's to the backup.
- The PostgreSQL image tag names its Debian release (`pg16-trixie`) because another release sorts text
  differently, which damages existing indexes. Don't change it without reindexing.
- Containers run without extra privileges, with read-only file systems, memory limits (about
  6 GB in all) and rotated logs.
- Caddy replaces `X-Forwarded-For` with the address that connected, so sign-in limits are per
  visitor. **Behind another proxy or CDN** (Cloudflare's proxy, say), every visitor would share
  the proxy's address: keep the DNS record direct, or configure Caddy's `trusted_proxies` with
  that proxy's addresses.
- Data is in the Docker volumes `qupetra_pgdata`, `qupetra_evidence`, `qupetra_redis` and
  `qupetra_caddy_data` (certificates). `docker compose down` keeps them; `down -v` deletes them.
- Backups use `scripts/backup.sh` and `scripts/restore.sh` ([BACKUP-RESTORE.md](BACKUP-RESTORE.md)).
- For a private test without a public domain, put `CADDY_GLOBAL_OPTIONS=local_certs` in `.env`:
  Caddy signs its own certificate and browsers warn about it.
