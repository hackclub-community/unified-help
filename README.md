# Unified Help

Unified Help puts all your Hack Club support tickets under one roof. Search, handle and analyze all your program tickets. See statistics for users across multiple Hack Club programs and search across the entire ticket corpus (and much more :p). Integrates with most Hack Club support channels.

## Structure

Unified Help comes in 2 parts -- the Unified Help platform itself (Next.js) and the Unified Help scraper (a Slack bot made in Node.js), which is accessible at https://github.com/normalperson543/unified-help-scraper

The Unified Help platform provides the frontend for interacting with tickets, auth stuff, etc. and the scraper indexes messages from Slack support channels.

You'll need both the scraper and this app to fully use Unified Help.

## Getting started

First, clone the GitHub repository:

```
git clone https://github.com/normalperson543/unified-help.git
```

This requires a Slack bot to be installed into your workspace. Go to https://api.slack.com/apps and create a new app with the `manifest.json` file provided in the root of this repository.

You'll also need to create an HCA app at https://auth.hackclub.com. Make sure you give your app `email, slack_id` OAuth permissions.

Rename .example.env to .env. Replace the variables with your own depending on your setup.

You will need to specify a DATABASE_URL linking to a Postgres database, a SCRAPER_API_URL pointing to your Unified Help Scraper bot, and a BETTER_AUTH_URL pointing to the URL the server is deployed on (usually http://localhost:3000).

## Deployment

Build the app:

```
npm run build
```

Start the server:

```
npm start
```

Open http://localhost:3000 to see the result.

## MCP server

Unified Help includes an [MCP](https://modelcontextprotocol.io) server so AI clients (Claude, Cursor and others) can read tickets and stats and handle tickets on a helper's behalf. It's served at `<BETTER_AUTH_URL>/mcp` over Streamable HTTP.

To connect, add `<BETTER_AUTH_URL>/mcp` as a remote MCP server in your client. The client registers itself and sends you to sign in with Hack Club; every tool then acts as you, with your normal permissions.

- **Reading and stats:** tickets, search, similar resolved tickets, backlog, SLA, trends, tags, leaderboards, user stats and bulk export.
- **Handling tickets:** reply, resolve (with macros in managed programs), reopen, assign, internal notes and tags. Replies are posted to Slack as you, so link your Slack account first.
- **Prompts:** `triage_queue`, `draft_answer` and `weekly_program_report`.

AI replies are off by default. Program organizers turn them on under **Allow replies from AI clients (MCP)** in program settings, and can set disclosure text that's added to every AI-sent reply.

The code lives in `app/mcp/route.ts` and `app/lib/mcp/`, built on shared logic in `app/lib/services/`, which the web app also uses.

## Development

First, install deps:

```
npm install
```

Next, build the Prisma types:

```
npx prisma generate
```

Next, push the schema to your database:

```
npx prisma migrate dev
```

Finally, run the development server:

```
npm run dev
```

Open https://localhost:3000 to see the result.

To run the Unified Help scraper, see the instructions at https://github.com/normalperson543/unified-help-scraper.