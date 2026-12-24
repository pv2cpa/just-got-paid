# “Just got paid”: the rules of the plan

One person, everything typed by hand, saved in their own browser.
All money is integer cents. All dates are local calendar dates ("YYYY-MM-DD"), no times, no time zones.

## 1. What the person enters

- Pay: two paydays a month (day 1..31, clamped to the month's last day, so 31 = last day) and a take-home amount for each.
  Option (default on): a payday that lands on a weekend or a US bank holiday is paid the last business day before.
  Any single check can have its own date and/or amount ("just this one"). Moving it does not change which check it is.
- Bills: name, amount, due day (clamped like paydays), repeats every 1, 3, 6 or 12 months (with a month it is due in when not monthly).
- Loans: name, balance (with the day it was typed, asOf, and the moment it was typed, at), yearly rate, monthly minimum, due day, and an extra amount from every check.
- Trips: name, leave date, optionally an earlier date the money is needed by, cost lines (planned amount each), spending logged against a line,
  and the total set aside so far (what is in the trip fund plus what has already been paid).
- Per check: savings amount, investing amount, and "everyday" = what groceries, gas and everyday things cost between two checks (the spending minimum).
- Optionally: money kept back for bills right now ("held"), typed when it matters.

Bank holidays: Jan 1, 3rd Mon of Jan, 3rd Mon of Feb, last Mon of May, Jun 19, Jul 4, 1st Mon of Sep, 2nd Mon of Oct, Nov 11, 4th Thu of Nov, Dec 25.
A fixed-date one that falls on a Sunday is observed on the Monday; on a Saturday it is not moved.

## 2. Checks

A check is identified "YYYY-MM-DD" with the month and the payday number as scheduled, not the date it lands: "2026-12-31", "2027-02-31" (February's
last-day check), "2027-02-15" (which really lands Fri Feb 12). The plan starts at one such check (settings.start); earlier ones do not exist for the plan.
Unfinished checks are taken in the order they land (ties: by id). Check i has date d_i, amount a_i, usual amount u_i (what that payday normally pays).
Its period runs [f_i, f_{i+1}), and every due date in it belongs to that check:
  f_0 = where the last finished check's period stopped (the "until" in its record); with no finished check, the earlier of the start check's usual date and d_0.
  f_i = max(d_i, f_0, till) for i >= 1.
  till = where the period of check 0 ended when a line on it was last ticked, as long as any line on it is ticked (check.till). What was already paid from it stays paid,
  also when the next check then lands sooner. When the next check then lands LATER and a loan ticked on check 0 has a minimum due in between, that check's period starts at till
  (f_1 = max(f_0, till)): the ticked amount does not hold that minimum, so the next check pays it.
So moving a payday never loses a bill and never counts one twice.
A due day moved after a finished check has paid that bill or loan: the same one is not due again. The next one is at least 16 days times the months between two of it (the smaller
of what it was and what it is now) after the last one paid, and in another calendar month. Moved to an EARLIER day: the next month's one, as always.
While a loan's line is ticked, a due day that would take its minimum out of that check's period, or bring one into it, is refused, with the reason: once the check is finished, or the line is not ticked, it can be changed.
Under Pay & bills, a bill a finished check keeps the money for is still shown as next on its own day until that day is over: it is only paid then.
If the paydays are changed while a check has lines ticked, or a finished check whose payday is gone is opened again, that check keeps the usual date and amount it had
(stored as check.own = { date, amount }) and stays in the plan next to the new ones, wherever it lands.

## 3. Must-pays

M_k (seen from check i, for the checks i+k, k = 0..25) = every bill due in that check's period + for every loan its minimum times the number of its due
dates in the period, at most what would still be owed on that check's date if ONLY minimums were paid from check i on (extras are not assumed).
A one-off amount for a bill on one check replaces that bill's amount for that check.

## 4. Keeping money back for a heavier check

Rent usually makes one check much heavier than the other, so the app evens the checks out. Seen from check i, over that check and the 25 after it (k = 0..25):
  R        = money kept back so far (can be negative: money still owed from a check that came up short)
  b_k      = min(a_{i+k}, u_{i+k})        a bigger check than usual counts as usual here, a smaller one as it is
  base     = (pay1 + pay2 - sum over all bills of amount / months between two of it) / 2         what a check has left after bills, on average
  normal_k = base - half the monthly minimum of every loan that is still owed after check i+k when ONLY minimums are paid from check i on
  usual    = floor(normal_0)
  room     = R + a_i - M_0                (the real amount of this check, bonus included)
  run_0    = room;  run_k = run_{k-1} + b_k - M_k
  even     = min over k of floor( run_k / (k+1) )        (for k = 0 that is room itself)
  soon     = min(even, normal_25)                        (an even share now may already count on a loan that ends)
  fair_k   = max(0, floor(max(normal_k, soon)))
  need_k   = sum_{j=1..k} (M_j + fair_j - b_j);   most = max(0, max over k>=1 of need_k)
Then
  room < 0        ->  free = room, keep = 0                                  (this check cannot even cover what is due)
  else even < 0   ->  free = max(room - most, min(room, everyday))           (a later bill cannot be covered whatever is kept: leave enough to live on)
  else usual > 0  ->  free = max(room - most, even)                          (what is more than later checks need, like a bonus, is not parked)
  else            ->  free = even
  keep = room - free; then keep is rounded UP to a whole dollar if free can absorb the difference.

What the kept money is said to be for ("Keep for Rent, due Feb 1"):
  j = the first later check that needs a real part of it: M_k + max(0, even) - b_k >= min(keep / 4, $100). With none, the check that set `even`.
  Named: the largest bill or loan minimum due on check j. If j is not the very next check and could pay its monthly bills by itself, only its bills that do not come every month count.
  Named as well: the largest bill that does not come every month, due up to the later of check j and the check that set `even`, if it is at least a fifth of what is kept.
  If that is the same bill: the largest monthly bill due on check j of at least a fifth of what is kept (not when only the ones that do not come every month counted).
  No name ("Keep for later bills") when check j is smaller just this once by more than its largest bill: then no bill of its own is why.

"With $X, this check is no tighter than the others" (asked on a first check, when nobody has said what is already there):
  X = min(M_0, the largest of 0 and sum_{j=0..k} (M_j + max(0, floor(normal_j)) - b_j) over all k, rounded up to a dollar).

## 5. Splitting the free money

Asks for check i:
  - each trip: need = max(0, expected cost (section 6) - set aside); n = number of checks from i on that land on or before the deadline, at least 1;
    ask = min(need, need/n rounded up to a whole dollar). Deadline = the "needed by" date if there is one, it is not after the leave date, and it has not
    passed on check i's date; otherwise the leave date. A trip that needs nothing asks for nothing.
  - savings: its amount.  investing: its amount.
  - each loan's extra: its amount, at most what is still owed on this check's date after the minimum paid from this check.
  - an amount chosen for "just this one" check replaces the usual one for that line (still at most what is needed or owed).
  - a line already ticked as moved is exactly the amount that was ticked (for a loan the tick holds minimum + extra together).
Two rounds of cutting:
  1. If free - sum of asks < everyday: lines that were neither ticked nor chosen for this check give, in this order, until everyday is left:
     investing; loan extras, lowest rate first; savings; trips, the one that leaves last first. Each cut is in whole dollars (rounded up) or the whole line;
     a line that would be left with less than $5 is cut to zero.
  2. If free - sum of asks is still < 0: lines chosen for this check give too, same order, until nothing is short. Ticked lines never change.
  rest = free - sum of asks;  spend = max(0, rest);  short = max(0, -rest)
R for the next check = keep - short.
Identity, always exact:  a_i + R_i + short = bills + loans (minimum + extra) + trips + savings + investing + keep + spend.

The lines are shown at their full amounts, with money kept from last time shown on top ("plus $612 kept from Dec 15").

## 6. Trip cost

Per cost line: expected = max(planned, spent), or exactly what was spent once it is marked "all paid".
A mark made while logging a payment ("That's everything for hotel") belongs to that payment: taking the payment back, or moving it to another cost, takes the mark back. So does taking back the
only payment on a cost. A mark made on the cost's own sheet stays when one of several payments is taken back. A cost that is all paid and is then planned (in Edit trip) for more than before, and
for more than was spent on it, is not all paid any more.
Once TODAY is after the leave date only what was really spent counts (so a finished trip asks for nothing, or only for what it went over).
What a check asks for a trip is judged as of the earlier of today and the date that check lands: one that landed before they left but is only finished afterwards still asks what it
asked then. If the trip fund was typed more than a day after they left, it is judged by today's date instead.
Still to set aside = max(0, expected - set aside). In the fund now = set aside - spent.
How much a trip will be short is judged on its deadline as seen from today: expected cost less what is set aside by the last check that lands on or before it
(with no such check, what is set aside now).

## 7. What if the trip costs $X more

Run the whole plan as is, and again with X more planned cost on the trip. Compare the lines of the first check on which any line differs, before and after (usually the
next check; the page says so when it is a later one). Totals run from the next check until the first check after which the trip is fully set aside in both plans
(inclusive); over that stretch what the other lines give up adds up to X if it can be covered. Loan payoff months are shown only if they change.
If the trip is never fully covered in the dearer plan, show how much it is short on the deadline.
"After that, everything goes back to normal" is only said when no other trip gave any of the money; one that did still needs it, and that is said instead.

## 8. Loans

Minimum and extra are treated as paid on the check's date (all minimums due in that check's period are paid on that date).
Interest is simple daily on the balance: balance * rate / 100 / 365 * days since the last payment, kept unrounded until a payment; a payment covers the
interest so far first (rounded to a cent), then the balance. Interest never earns interest.
A typed balance already includes a minimum that was due on or before the day it was typed (asOf): a minimum counts only for due dates after asOf.
A minimum due after that day but before the first check's period is paid from money that was already there: it comes off the balance once its day has come. No check pays it. (Not when the due day was changed to it only after that day.)
The same goes for one that falls in the period of a finished check that was never asked for it, because the loan was added, moved to that day, given its first minimum or owed on again after that check was
finished (and that is not the same one as a minimum already paid, rule 2), from the day of that change on. The app says so when it is saved. When that check is opened again it asks for it itself. If it is due the very day the balance is typed, only the person knows whether it is
already in that balance: then the app says to pay it if that has not been done yet, and to type the new balance.
A minimum that came off the balance by itself in one of these two ways counts as paid (rule 2). When the loan is changed or its balance typed after that, its day is kept with the loan: the same one is not
asked for again under a new due day, and the app says so ("The one due Jan 8 counts as paid. The next is Feb 20."). A check opened again after that does not ask for it either: it is in the balance.
Payoff date = date of the check that brings it to zero. On the Loans page the date and interest come from the whole plan, so with the extra that really fits on each check.
They are compared with paying just the minimum on that loan. Trying another extra runs the whole plan again with it.
Never = not paid off within 1,440 checks (60 years), or over 48 checks no loan ended and none got smaller, neither its balance nor the balance with its unpaid interest.
Changing only the rate keeps the balance and the unpaid interest as they were on the day of the last payment, and counts with the new rate from there.

## 9. Finishing a check

Loans, trips, savings and investing are ticked one by one as the money is moved; a tick fixes that line's amount. Bills and money kept back have no tick: they stay in checking.
"I've moved the money" (or ticking the last line) writes ONE record for the check: date, where its period stopped, amount, every line, money kept, time.
Loan balances, trip money and money kept are always worked out: latest number typed + records made after it was typed.
Undo (opening the last finished check again) deletes the record. Numbers typed after that check was finished had its payments in them, so those are taken out again: the loan's payment is
added back to the balance, the trip amount is taken out of the fund, and both are asked for on the opened check at the same amounts as before (as "just this one" amounts), so finishing it once
more leads back to exactly the numbers typed. (A trip fund that held less than that check gave when it was typed is left as typed.) Money kept that was typed after the check gives way to what
that check started with. The balance then counts from the day it was typed, or from the day before that check's first minimum was due if that is earlier, so that minimum is still paid by it.
If interest is still unpaid after that check, all of its payment had gone to interest: then the unpaid interest goes up by it and the balance stays. If there is more in the trip fund than
the trip needs, the trip's line stays ticked, because an open line would not ask for that amount again.
The opened check keeps the date and the amount it had, whatever the pay, the paydays or the weekend choice are now (written as "just this one" where they would differ).
A check whose payday no longer exists keeps its date and usual amount when it is opened again.
Undo is not offered once a loan or trip that got money from that check has been removed: the page says which one.
  - loan: start from the typed balance on its asOf day and replay the records made AFTER the moment it was typed, in order: minimum (for due dates after asOf) + extra.
    A record made before that moment is already in the typed number, minimum included. So a typed balance is the balance shown.
  - trip: typed total + trip lines of records made after it was typed.
  - money kept: the typed amount if it was typed after the last record, otherwise the last record's keep - short.
Pages show loans and trips with what is ticked on the check in hand already taken off or added. Typing a loan balance while its line is ticked stores the balance that,
after that payment, gives exactly the number typed. Typing a trip fund while its line is ticked stores the fund without the ticked amount, which counts once the check is finished.
A line that is ticked cannot be changed for that check; a new amount "from each check" starts with the next one.
If a newer check has landed while older ones are unfinished, the app asks once: did you finish them? Yes = records as planned. No = records with only the ticked lines,
bills and loan minimums counted as paid, and money kept unknown (0, and asked for).

Keeping the example as one's own plan ("Keep the example and edit it instead"): what was finished or ticked in it was only tried out, unless a check that did not come with the example was
finished on or after its payday (answering "No" to "Did you finish …?" is not finishing it). Then only the label goes. Otherwise the checks the example came with go, every other check is open again
without ticks (an amount or a day of its own stays), and the plan starts at the last check that has landed, or the next one if none has. Loans and the trip fund are what they were before anything was
tried, and what is already there for bills is asked. It can be undone.

Starting over ("Use my own numbers", or loading the example) writes a new plan next to the old one and switches to it. The old plan's documents stay until the message with Undo is gone
(8 seconds, the next change, or the page being closed: then until the next time someone starts over); Undo switches back.
What was typed into the long sheet "Your numbers" is kept, also when it is closed halfway or the phone ends the page, until a plan is made from it.
A sheet that is open follows the plan into a new day; what was typed in it stays.
When another tab saves something while a message with Undo is showing, the Undo goes: it would take that back as well.

## 10. Starting split

typical = "usual" of section 4 as seen from the next check.
share = typical - what the trips ask of the next check - max(everyday, half of typical); at least 0.
Savings gets 45% of it. If the highest-rate loan that is not paid off is at 8% or more, the other 55% goes to that loan as extra and investing starts at 0.
Otherwise the highest-rate loan gets 15% and investing 40%; with no loan, investing gets 55%. All rounded down to $5.

When a loan is done, what is "free again" a month is its minimum and the extra it really got in a month (the best of its last payments, without the very last), never more than the extra chosen.

## Example data (today is Thu 2026-12-24)

Pay: 15th $2,140 and last day $2,140. -> Dec 31 (Thu), Jan 15 (Fri), Jan 29 (Fri), Feb 12 (Fri, because Mon Feb 15 is Presidents' Day), Feb 26 (Fri), Mar 15 (Mon) ...
Bills: Rent $1,180 on the 1st; Streaming $28 on the 5th; Electric $95 on the 8th; Internet $60 on the 12th; Phone $45 on the 18th; Car insurance $112 on the 20th
Loans: Car loan $8,350 at 7.2%, min $246, 10th, extra $0; Student loan $14,200 at 5.5%, min $168, 21st, extra $0; Credit card $1,900 at 22.9%, min $60, 25th, extra $125
Trip: Disney World, leaves Sat 2027-03-13, planned: Flights $640, Hotel $980, Park tickets $620, Food and extras $410 = $2,650; $1,100 set aside in total ($790 typed, $310 from the Dec 15 check); paid: Flights $640 (everything), Hotel deposit $200
Per check: savings $125, investing $50, everyday $500. The Nov 30 and Dec 15 checks are done; Dec 15 left $612 kept.

Dec 31 check: $2,140 + $612 kept = $2,752.
  Bills before Jan 15: rent 1180 + streaming 28 + electric 95 + internet 60 = 1363. Car loan 246. Credit card 125 extra. Disney (2650-1100)/5 = 310. Savings 125. Investing 50. Left to spend 533. Sum 2752.
Jan 15 check: bills 157, student loan 168, credit card 60 + 125 = 185, Disney 310, savings 125, investing 50, keep 612 for rent on Feb 1, left to spend 533. Sum 2140.
Disney +$300 -> 370 per check instead of 310; left to spend 533 -> 500; investing 50 -> 23.
