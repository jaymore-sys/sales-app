// Full three-role walkthrough against a FRESH database.
//   SALES_CONFIG=/path/to/config.php php -S 127.0.0.1:8098 -t .
//   node tests/e2e.js [screenshot-dir]     (needs the playwright package)
const { chromium } = require('playwright');
const assert = require('node:assert');

const base = process.env.BASE || 'http://127.0.0.1:8098/';
const shots = process.argv[2];
const errors = [];

(async () => {
  const browser = await chromium.launch();
  const open = async (width, height) => {
    const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
    page.on('pageerror', e => errors.push(e.message));
    // Refused actions answer 4xx on purpose; only script errors matter here.
    page.on('console', m => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && errors.push(m.text()));
    await page.goto(base);
    return page;
  };
  const shot = async (page, name) => { if (shots) { await page.waitForTimeout(1300); await page.screenshot({ path: `${shots}/${name}.png` }); } };
  const signIn = async (page, username) => {
    await page.fill('[name=username]', username);
    await page.fill('[name=password]', 'password1');
    await page.click('.panel button');
    await page.waitForSelector('#view h1');
  };
  const submit = page => page.click('#sheet button:not([type])');
  const tab = async (page, name) => { await page.click(`nav [data-tab=${name}]`); await page.waitForSelector(`#view[data-screen=${name}]`); };

  // admin: first run, team, company
  const admin = await open(1280, 800);
  await admin.waitForSelector('[name=key]');
  await admin.fill('[name=key]', 'test-setup-key');
  await admin.fill('[name=name]', 'Asha Admin');
  await shot(admin, '1-setup');
  await signIn(admin, 'asha');
  await tab(admin, 'team');
  for (const [name, username, role] of [['Sam Kumar', 'sam', 'sales'], ['Ian Store', 'ian', 'inventory']]) {
    await admin.click('[data-act=person]:has-text("Add employee")');
    await admin.fill('#sheet [name=name]', name);
    await admin.fill('#sheet [name=username]', username);
    await admin.fill('#sheet [name=password]', 'password1');
    await admin.selectOption('#sheet [name=role]', role);
    await submit(admin);
    await admin.waitForSelector(`#team >> text=${name}`);
  }
  await tab(admin, 'company');
  await admin.fill('#company [name=company]', 'Valencia Nutrition');
  await admin.fill('#company [name=address]', '12 MG Road, Chennai');
  await admin.click('#company .btn');
  await admin.waitForSelector('.toast.good >> text=Company details saved');

  // inventory manager adds items
  const inv = await open(390, 844);
  await shot(inv, '2-signin-phone');
  await signIn(inv, 'ian');
  await tab(inv, 'stock');
  for (const [brand, name, sku, gst, stock] of [['Valencia', 'Valencia Water 1L', 'VW1', '18', '40'], ['Bounce', 'Bounce Energy 250ml', 'BE250', '28', '12'], ['Crunzzo', 'Crunzzo Puffs 60g', 'CP60', '12', '8']]) {
    await inv.click('[data-act=item]:has-text("Add item")');
    await inv.selectOption('#sheet [name=brand]', brand);
    await inv.fill('#sheet [name=name]', name);
    await inv.fill('#sheet [name=sku]', sku);
    await inv.fill('#sheet [name=gst]', gst);
    await inv.fill('#sheet [name=stock]', stock);
    await submit(inv);
    await inv.waitForSelector(`#stock >> text=${name}`);
  }
  await shot(inv, '3-stock-phone');
  await tab(inv, 'requests');

  // sales person sends a request with their own rate
  const sales = await open(390, 844);
  await signIn(sales, 'sam');
  await tab(sales, 'sell');
  const customer = '<script>window.pwned=1</script> Stores';
  await sales.fill('#sale [name=customer_name]', customer);
  await sales.fill('#sale [name=phone]', '9876543210');
  await sales.fill('#sale [name=address]', '4 Beach Road');
  await sales.click('.tile:has-text("Valencia Water")');
  await sales.fill('.line:nth-child(1) [data-line=qty]', '10');
  await sales.fill('.line:nth-child(1) [data-line=rate]', '120.50');
  await sales.click('.tile:has-text("Bounce Energy")');
  await sales.fill('.line:nth-child(2) [data-line=qty]', '2');
  await sales.fill('.line:nth-child(2) [data-line=rate]', '900');
  await sales.click('[data-act=pickBrand][data-v=Crunzzo]');
  assert.equal(await sales.inputValue('#sale [name=customer_name]'), customer, 'brand chip must not submit or clear the form');
  // 10 x 120.50 + 18% = 1421.90 ; 2 x 900 + 28% = 2304.00
  assert.match(await sales.textContent('#draft-total'), /3,725\.90/);
  await shot(sales, '4-new-sale-phone');
  await sales.click('.sendbar .btn');
  await sales.waitForSelector('.slip.is-pending');
  await shot(sales, '5-sent-phone');

  // inventory sees it without reloading and approves
  await inv.waitForSelector('.slip.is-pending', { timeout: 9000 });
  assert.equal(await inv.evaluate(() => window.pwned), undefined, 'customer name must render as text');
  await shot(inv, '6-queue-phone');
  await inv.click('[data-act=approve]');
  await submit(inv);
  await inv.waitForSelector('.slip.stamping .stamp:has-text("Approved")');
  await inv.waitForSelector('.slip', { state: 'detached', timeout: 9000 });
  await tab(inv, 'stock');
  assert.equal(await inv.textContent('.item:has-text("Valencia Water") .count b'), '30');
  assert.equal(await inv.textContent('.item:has-text("Bounce Energy") .count b'), '10');

  // sales person is told, records a payment, opens the invoice
  await sales.waitForSelector('.toast >> text=approved', { timeout: 9000 });
  await sales.click('[data-act=filter][data-v=approved]');
  await shot(sales, '7-approved-phone');
  await sales.click('[data-act=pay]');
  await sales.fill('#sheet [name=amount]', '1000');
  await submit(sales);
  await sales.waitForSelector('.pay >> text=2,725.90');
  await sales.click('[data-act=invoice]');
  await sales.waitForSelector('#invoice >> text=INV-00001');
  await shot(sales, '8-invoice-phone');
  await sales.click('[data-act=close-invoice]');

  // a second request is rejected with a reason
  await tab(sales, 'sell');
  await sales.fill('#sale [name=customer_name]', 'Lakshmi Traders');
  await sales.fill('#sale [name=phone]', '9000000000');
  await sales.fill('#sale [name=address]', 'Anna Nagar');
  await sales.click('[data-act=pickBrand][data-v=All]');
  await sales.click('.tile:has-text("Crunzzo Puffs")');
  await sales.fill('.line [data-line=qty]', '50');
  await sales.fill('.line [data-line=rate]', '15');
  await sales.click('.sendbar .btn');
  await sales.waitForSelector('.slip.is-pending');
  await tab(inv, 'requests');
  await inv.waitForSelector('.slip .short >> text=Only 8 in stock', { timeout: 9000 });
  await inv.click('[data-act=approve]');
  await submit(inv);
  await inv.waitForSelector('#sheet .error >> text=Not enough');
  await inv.click('#sheet [data-act=close]');
  await inv.click('[data-act=reject]');
  await inv.fill('#sheet [name=reason]', 'Not enough stock this week');
  await submit(inv);
  await sales.waitForSelector('.toast.bad >> text=rejected', { timeout: 9000 });

  // admin sees the totals
  await tab(admin, 'home');
  await admin.waitForSelector('.figure >> text=3,725.90');
  await shot(admin, '9-overview-desktop');
  await tab(admin, 'requests');
  await admin.click('[data-act=filter][data-v=all]');
  await shot(admin, '10-requests-desktop');
  await tab(admin, 'team');
  await shot(admin, '11-team-desktop');

  // no sideways scrolling on a small phone
  for (const page of [sales, inv, admin]) {
    await page.setViewportSize({ width: 320, height: 700 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320, 'page wider than a small phone');
  }

  assert.deepEqual(errors, []);
  console.log('ALL PASS');
  await browser.close();
})().catch(e => { console.error(e.message, errors); process.exit(1); });
