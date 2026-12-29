<a name="readme-top"></a>

# Connect 4

Play it here: <https://bell-kevin.github.io/connect4game/>

<p>
  <img src="screenshots/phone-dark.png" alt="A game on a phone in dark mode. The player whose turn it is has their whole card lit up." width="250">
  <img src="screenshots/phone-win.png" alt="A win on a phone in light mode. The four discs are ringed and the board stays in view." width="250">
  <img src="screenshots/phone-past-games.png" alt="The list of past games, each with a small picture of how it ended." width="250">
</p>

A simple but fun Connect 4 game for two people in the same room. Put one phone on the table, take turns dropping discs, and get four in a row before the other person does. It's free, with no ads, no sign-in and no tracking.

## What's in it

- **Two players, one phone:** the board is ready as soon as the page opens. The card of whoever's turn it is lights up in their color, so everyone at the table can see it.
- **Take aim:** tap a column, or hold and slide to see where your disc will land. Two quick taps never drop two discs.
- **Discs that fall like discs:** they speed up, bounce and click into place. When a new game starts, the old ones drop out of the bottom.
- **Names and a running score:** whoever went second starts the next game.
- **Undo and redo**, even after a win.
- **Past games:** every finished game is kept on your device, and you can step through it disc by disc.
- **Someone to play when you're alone:** a computer player with four levels, from Easy (good for kids) to Expert, plus a hint button.
- **Works offline**, picks up where you left off, and can be added to your home screen.
- **Easy to see and use:** a star on every red disc and a ring on every yellow one, so color is never the only clue. It works with a keyboard, a screen reader, large text, less motion, and in light or dark mode.

## How to play

Take turns dropping a disc into one of the seven columns. It falls to the lowest open spot. The first player with four in a row wins: across, up and down, or on a diagonal. If the board fills up first, it's a draw.

On a keyboard, `1` to `7` drop a disc, or use the arrow keys and `Enter`. `U` is undo, `R` redo, `N` a new game and `?` the rules.

## How the computer plays

It looks ahead through the moves both sides could make, in a separate thread so the board stays smooth.

| Level | How it plays |
| --- | --- |
| Easy | Takes a win when it sees one, but often misses your threats. |
| Medium | Always blocks a line of three, and looks three discs ahead. |
| Hard | Looks nine discs ahead. |
| Expert | Looks as far as it can in a second: a dozen discs or more early on, and to the very end once the board fills up. |

## Run it yourself

You need Node.js 22.18 or newer.

```bash
npm ci                # install exactly what package-lock.json lists
npm run dev           # start it on your computer, with live reload
npm test              # test the rules, the computer player and saving
npm run build         # check the types and build the site into dist/
npm run test:browser  # play whole games in real browsers (after a build)
```

The browser tests need their browsers once: `npx playwright install chromium webkit`.

The rules are in [`src/engine/rules.ts`](src/engine/rules.ts) and the computer player is in [`src/engine/ai.ts`](src/engine/ai.ts). Neither needs a browser, so they're easy to reuse. Every pull request runs all the tests, and every push to `main` publishes the site to GitHub Pages.

Built with React, TypeScript and Vite, with nothing else in the page.

## License

Copyright (C) 2025-2026 Kevin Bell.

This program is free software: you can redistribute it and/or modify it under the terms of the [GNU Affero General Public License](LICENSE) as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

Connect 4 is a trademark of Hasbro. This is an independent project, not made or endorsed by Hasbro.

--------------------------------------------------------------------------------------------------------------------------
== We're Using GitHub Under Protest ==

This project is currently hosted on GitHub.  This is not ideal; GitHub is a
proprietary, trade-secret system that is not Free and Open Source Software
(FOSS).  We are deeply concerned about using a proprietary system like GitHub
to develop our FOSS project. I have a [website](https://bell-kevin.github.io/) where the
project contributors are actively discussing how we can move away from GitHub
in the long term.  We urge you to read about the [Give up GitHub](https://GiveUpGitHub.org) campaign 
from [the Software Freedom Conservancy](https://sfconservancy.org) to understand some of the reasons why GitHub is not 
a good place to host FOSS projects.

If you are a contributor who personally has already quit using GitHub, please
email me at **bellKevin@pm.me** for how to send us contributions without
using GitHub directly.

Any use of this project's code by GitHub Copilot, past or present, is done
without our permission.  We do not consent to GitHub's use of this project's
code in Copilot.

![Logo of the GiveUpGitHub campaign](https://sfconservancy.org/img/GiveUpGitHub.png)

<p align="right">(<a href="#readme-top">back to top</a>)</p>
