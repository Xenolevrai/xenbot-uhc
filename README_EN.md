# XenBot — Discord bot for UHC servers

A full-featured Discord bot for **Minecraft UHC** communities: game organisation (sign-ups, draws,
whitelist), a **blacklist shared** between partner servers, tickets, captcha, moderation, recruitment,
Twitch alerts, and a **website with a dashboard** to configure everything without typing commands.

It links to a Minecraft server running [xenuhc-plugins](https://github.com/Xenolevrai/xenuhc-plugins) for
Discord ↔ Minecraft account linking, in-game blacklist, ELO leaderboard and rank roles.

This is the bot of the French **XenUHC** server, released under GPL-3.0: host **your own instance** for free.
Messages, website and documentation are in **French**.

## Quick start

Requirements: **Node.js 20+**.

```bash
git clone https://github.com/Xenolevrai/xenbot-uhc.git
cd xenbot-uhc
npm install
cp .env.example .env    # fill DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, OWNER_ID
npm run dev             # bot + website on http://localhost:8080, with a bundled local MongoDB
```

In the Discord developer portal, enable the **Server Members** and **Message Content** privileged intents and
add `http://localhost:8080/auth/discord/callback` to the OAuth2 redirects.

Production: `npm start` with a MongoDB database (`MONGO_URI`, MongoDB Atlas free tier works) behind an HTTPS
domain. Step-by-step guide (VPS, hosting platforms, Minecraft link): [docs/INSTALLATION.md](docs/INSTALLATION.md)
(French). Every variable is documented in [`.env.example`](.env.example).

`npm test` runs the test suites against an in-memory database.

## Contact

Questions, ideas, or need a custom plugin or bot for your server? Message me on Discord: **`Xenolevrai`**.
For bugs, please open an issue on this repository.

## License

[GPL-3.0](LICENSE). Fonts in `public/fonts/` are under the OFL.
Made by **Xenolevrai**. A ⭐ is always appreciated.
