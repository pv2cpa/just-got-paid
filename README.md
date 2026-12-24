# Just got paid

“I just got paid. Where should this money go?”

A small app for your phone. It opens on your next check and shows what to put toward each loan, trips, savings and investing, what stays in checking for bills, and what’s left to spend. You type everything in by hand, and you move the money yourself in your bank app.

- **Next check**: the split, line by line. Tick each one once you’ve moved the money.
- **Loans**: balance, rate and minimum for each loan. Slide the extra payment to see how much sooner it’s paid off.
- **Trips**: what a trip should cost, what you really spent, what’s still to set aside, and what happens to the rest of the plan if it costs more.
- **Pay & bills**: paydays, amounts and bills. Any single check can have its own date or amount.

## Your numbers stay with you

They’re saved in the browser you type them in, on that device only. They’re never sent anywhere and they aren’t in this repository; the numbers in `example.js` are made up. That also means there’s no sync and no backup: clearing the browser’s data deletes the plan, and so does deleting the app’s icon from an iPhone’s Home Screen.

**On an iPhone or iPad:** open the page in Safari and tap Share (if you don’t see it, it’s in the menu next to the address), then Add to Home Screen. Open it from there *before* you type your numbers. What you type in Safari doesn’t move to the Home Screen copy, and Safari can delete it if you don’t come back for a week.

## Run it on your computer

It’s plain HTML, CSS and JavaScript, with nothing to install or build. It needs a small web server, because browsers don’t load JavaScript modules from a file:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

Tests (Node 20 or newer):

```bash
npm test
```

This is arithmetic on the numbers you type, not financial advice.
