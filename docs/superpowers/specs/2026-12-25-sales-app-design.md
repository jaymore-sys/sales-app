# Sales app: design (approved 2026-12-25)

## Intent
Valencia's sales team records sales for three brands (Valencia, Bounce, Crunzzo).
A sale only counts, and stock only leaves, after the inventory manager approves it.

Reference for look and feel: the old "Distributer Dashboard" at
sienna-walrus-972530.hostingersite.com (phone-style, brand colours and logos).

## Roles
One login page; each user lands on their own role's screen.

| Action | Admin | Sales | Inventory |
|---|---|---|---|
| Add / disable employees, reset passwords | yes | | |
| Company details for invoices | yes | | |
| Add / edit items, change stock | yes | | yes |
| Create a sale request, set the rate | yes | yes | |
| Cancel own pending request | yes | yes | |
| Approve / reject (with reason) | yes | | yes |
| Record a payment | yes | own sales | |
| See requests, sales, invoices | all | own | all |
| Totals and low-stock list | all | own sales | stock |

## Rules
- Request: customer name, phone, address, optional GSTIN, due date, and lines of
  item + quantity + rate. The salesperson sets the rate; admin does not.
- States: pending -> approved | rejected | cancelled. Only approved is a sale.
- Stock is deducted on approval, in one transaction, and never goes below zero.
  If any line is short, nothing is deducted and the request stays pending.
- Every stock change is logged (who, item, +/-, why).
- Invoice: only for approved sales, numbered consecutively at approval. Rates
  exclude GST; the item's GST % is added. GST shows as one amount (no
  CGST/SGST/IGST split). Printed or saved as PDF from the browser.
- Payments: many per sale, never more than what is owed. Status: unpaid, part,
  paid, overdue (past due date with a balance).
- Low stock: stock <= the item's alert level.
- New requests and status changes appear without a page refresh (polling, 5 s).

## Approaches
1. **PHP + MySQL on Hostinger, plain HTML/CSS/JS** (picked). Lives on the server
   already paid for; no build step, so the existing Git auto-deploy just works.
   Trade-off: we write login and sessions ourselves.
2. React + Supabase. Ready-made login and live updates; adds an outside service
   and a build step the auto-deploy does not run.
3. React + Firebase, like the old app. Familiar; approval and stock rules are
   harder to enforce safely there.

## Constraints
- angular-cornflowerblue-yak-70.hostingersite.com auto-deploys `main` of
  jaymore-sys/sales-app, repository root = web root, no build. Anything not meant
  to be public must be blocked by `.htaccess`.
- Database password lives in a config file outside the web root, never in git.
- First admin is created on the site with a setup key from that config file.
- Works on phone and computer. Animated, and respects "reduce motion".

## Not included
Excel export, customer price history, editing or cancelling an
approved sale, password reset by email.

## Change (2026-12-25): dashboard look and reimbursements
- Every role lands on a dashboard: figures, a by-day chart, what needs attention.
  Lists are tables (cards on phones) with a detail panel.
- Reimbursement: the sales person sends category, amount, date, details and 1 to 5
  bills (JPG, PNG or PDF, 3 MB each; photos are shrunk in the browser first).
- States: pending -> approved -> paid, or rejected (with reason) / cancelled (by
  the sender). Only the admin approves, rejects and marks paid.
- Bills are stored in the database and shown only to their sender and the admin.
  The inventory manager sees no claims.

## Change (2026-12-25): made to order
Production happens after a sales request, so stock is optional and never blocks a
request or an approval. This replaces the "never goes below zero" rule above.
- A product needs no stock figure or low-stock level.
- Approval subtracts the quantity; below zero means "to produce".
- The inventory manager records production to clear it. Removing stock that does
  not exist is still refused.
