# TimeCapsules

TimeCapsules is a website for making books with friends, family, or a partner. Make a photo book for a trip or gathering, or put letters into an envelope book for someone to open on a date or at a moment that feels right.

## Try the website

Use Node.js 22.12 or newer and a local MongoDB Community Server on port 27017.

1. Run `npm ci` in the TimeCapsules folder.
2. Start MongoDB. If `mongod` is on your PATH, run `npm run mongo:local` from the project folder. The launcher also accepts `MONGOD_PATH` pointing to a MongoDB executable.
3. Run `npm run dev` in another terminal and open [TimeCapsules](http://127.0.0.1:5173).

The API creates the demo accounts, books, and sample album on its first connection to the database. Copy `backend/.env.example` to `backend/.env` to set a different local MongoDB connection. To serve a production build locally, run `npm run build` and then `npm start` with MongoDB running. Open [TimeCapsules on port 4000](http://127.0.0.1:4000).

Open the [Lisbon photo book](http://127.0.0.1:5173/#/example-album) without an account. Sign in as Sara to try creating a photo book or making a share link from **My books**.

| Account | Demo email | What you can try |
| --- | --- | --- |
| Sara | sara@timecapsules.test | Start here. Sara owns *Before the next trip*, received *A little piece of home*, and contributed to *Your first week away*. |
| Omar | omar@timecapsules.test | Open *The family*, manage its members, or review the draft gift for Lina. |
| Lina | lina@timecapsules.test | Open Contributions to find invites and write a message. |
| Mariam | mariam@timecapsules.test | See which family books she can access and which messages she wrote. |

All four accounts use the password **capsule**.

Use **My books**, **Received**, **Contributions**, and **Organizations** to see the account's workspace. To try a new gift:

1. Sign in as Sara. Select **New envelope book** in **My books**, choose *Friday friends*, set Omar as the recipient, and invite Lina.
2. Add an envelope. Open **Write a message** to add text, a photo, or a voice note. You can also sign in as Lina and add one through Contributions.
3. Sign in as Sara again. Open **Preview book** to check the recipient view and envelopes. Then open **Review & share** and share the book.
4. Sign in as Omar and find the book under Received.

The app supports one photo and one voice note per contribution. Photos can be up to 10 MB. Audio uploads can be up to 15 MB. Microphone recording requires browser permission and stops after 60 seconds. You can also upload an audio file.

Books, organization memberships, and attachments are stored in local MongoDB.

## Hosted demo

The repository root is configured for Vercel. Connect a MongoDB Atlas database to the Vercel project using the server-side `MONGODB_URI` environment variable. The hosted demo uses the `timecapsules` database by default. Set `MONGODB_DB` only to choose a different database on the same cluster. The first API request creates the fictional demo data.

The hosted demo accepts up to 4 MB per photo book upload and up to 4 MB combined per envelope message. Local uploads use the limits listed above.

## Project folders

- [frontend](frontend) contains the Vite and React website.
- [Photo assets](frontend/public/assets) contains the website's bundled images. The Lisbon photos are credited in the sample gallery.
- [backend](backend) contains the Node.js API, MongoDB seed data, and local database launcher.
