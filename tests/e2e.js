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
    await page.waitForSelector('#view[data-screen=home]');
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
    await inv.click('[data-act=item]:has-text("Add product")');
    await inv.selectOption('#sheet [name=brand]', brand);
    await inv.fill('#sheet [name=name]', name);
    await inv.fill('#sheet [name=sku]', sku);
    await inv.fill('#sheet [name=gst]', gst);
    await inv.fill('#sheet [name=stock]', stock);
    await submit(inv);
    await inv.waitForSelector(`#list >> text=${name}`);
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
  await sales.waitForSelector('tr .badge.pending');
  await shot(sales, '5-sent-phone');

  // inventory sees it without reloading and approves
  await inv.waitForSelector('tr .badge.pending', { timeout: 9000 });
  assert.equal(await inv.evaluate(() => window.pwned), undefined, 'customer name must render as text');
  await shot(inv, '6-queue-phone');
  await inv.click('[data-act=approve]');
  await submit(inv);
  await inv.waitForSelector('tr .badge.stamped:has-text("Approved")');
  await inv.waitForSelector('#list tbody tr', { state: 'detached', timeout: 9000 });
  await tab(inv, 'stock');
  assert.equal(await inv.textContent('tr:has-text("Valencia Water") .count'), '30');
  assert.equal(await inv.textContent('tr:has-text("Bounce Energy") .count'), '10');

  // sales person is told, records a payment, opens the invoice
  await sales.waitForSelector('.toast >> text=approved', { timeout: 9000 });
  await sales.click('[data-act=filter][data-v=approved]');
  await shot(sales, '7-approved-phone');
  await sales.click('tr [data-act=pay]');
  await sales.fill('#sheet [name=amount]', '1000');
  await submit(sales);
  await sales.click('tr [data-act=open-sale].btn');
  await sales.waitForSelector('#drawer .sums >> text=2,725.90');
  await shot(sales, '7b-detail-phone');
  await sales.click('#drawer [data-act=invoice]');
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
  await sales.waitForSelector('tr .badge.pending');
  await tab(inv, 'requests');
  await inv.waitForSelector('tr .make >> text=Needs production', { timeout: 9000 });
  await inv.click('[data-act=reject]');
  await inv.fill('#sheet [name=reason]', 'Rate too low');
  await submit(inv);
  await sales.waitForSelector('.toast.bad >> text=rejected', { timeout: 9000 });

  // sales person claims money back with a bill
  await tab(sales, 'claims');
  await sales.click('[data-act=claim-new]');
  await sales.fill('#sheet [name=amount]', '450.50');
  await sales.fill('#sheet [name=note]', 'Petrol for Anna Nagar round');
  await sales.click('#sheet button:not([type])');
  await sales.waitForSelector('#sheet .error >> text=Add at least one bill');
  await sales.setInputFiles('#bills', { name: 'petrol.png', mimeType: 'image/png', buffer: await sales.screenshot() });
  await sales.waitForSelector('#picked img');
  assert.equal(await sales.isHidden('#sheet .error'), true, 'old warning clears once a bill is added');
  await sales.setInputFiles('#bills', { name: 'toll.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') });
  await sales.waitForSelector('#picked figure:nth-child(2)');
  await shot(sales, '12-claim-form-phone');
  await sales.click('#sheet button:not([type])');
  await sales.waitForSelector('tr .badge.pending');
  await shot(sales, '13-claims-phone');

  // admin reads the bills, approves and pays
  await admin.waitForSelector('.toast >> text=New reimbursement from Sam Kumar', { timeout: 9000 });
  await tab(admin, 'claims');
  await admin.click('tr [data-act=open-claim].btn');
  await admin.waitForSelector('#drawer .bills img');
  await admin.waitForFunction(() => document.querySelector('#drawer .bills img').naturalWidth > 0);
  await shot(admin, '14-claim-detail-desktop');
  await admin.click('#drawer [data-act=claim-approve]');
  await submit(admin);
  await admin.click('tr [data-act=claim-paid]');
  await submit(admin);
  await admin.waitForSelector('tr .badge.paid', { timeout: 9000 });
  await sales.waitForSelector('tr .badge.paid', { timeout: 9000 });
  await shot(admin, '15-claims-desktop');

  // dashboards
  await tab(admin, 'home');
  await admin.waitForSelector('.kpi >> text=3,725.90');
  await admin.waitForSelector('#chart .trace');
  await admin.hover('#chart svg', { position: { x: (await admin.locator('#chart svg').boundingBox()).width - 14, y: 100 } });
  await admin.waitForSelector('#chart .tip >> text=3,725.90');
  await shot(admin, '9-overview-desktop');
  await admin.click('[data-act=period][data-v="7"]');
  await admin.waitForSelector('#chart .trace');
  for (const [page, name] of [[sales, '16-sales-home-phone'], [inv, '17-inventory-home-phone']]) {
    await tab(page, 'home');
    await shot(page, name);
  }
  await tab(admin, 'stock');
  await shot(admin, '18-stock-desktop');
  await tab(admin, 'requests');
  await admin.click('[data-act=filter][data-v=all]');
  await shot(admin, '10-requests-desktop');
  await tab(admin, 'team');
  await shot(admin, '11-team-desktop');

  // made to order: more than the stock is approved, listed for production, then produced
  await tab(sales, 'sell');
  await sales.fill('#sale [name=customer_name]', 'Big Order Mart');
  await sales.fill('#sale [name=phone]', '9000000001');
  await sales.fill('#sale [name=address]', 'T Nagar');
  await sales.click('.tile:has-text("Crunzzo Puffs")');
  await sales.fill('.line [data-line=qty]', '50');
  await sales.fill('.line [data-line=rate]', '15');
  await sales.click('.sendbar .btn');
  await sales.waitForSelector('tr .badge.pending');
  await tab(inv, 'requests');
  await inv.click('[data-act=filter][data-v=pending]');
  await inv.waitForSelector('tr:has-text("Big Order Mart")', { timeout: 9000 });
  await inv.click('tr [data-act=approve]');
  await inv.waitForSelector('#sheet .make >> text=42 to produce');
  await submit(inv);
  await inv.waitForSelector('#list tbody tr', { state: 'detached', timeout: 9000 });
  await tab(inv, 'home');
  await inv.waitForSelector('#lower >> text=42 case ordered and not yet made');
  await shot(inv, '19-to-produce-phone');
  await inv.click('#lower [data-act=adjust]');
  assert.equal(await inv.inputValue('#sheet [name=qty]'), '42');
  await submit(inv);
  await inv.waitForSelector('#lower >> text=Approved orders that need making appear here', { timeout: 9000 });
  await tab(inv, 'stock');
  await inv.waitForSelector('tr:has-text("Crunzzo Puffs") >> text=Made to order');
  await inv.click('[data-act=item]:has-text("Add product")');
  await inv.fill('#sheet [name=name]', 'No Stock Figures');
  await inv.fill('#sheet [name=sku]', 'NSF1');
  await submit(inv);
  await inv.waitForSelector('tr:has-text("No Stock Figures") >> text=Made to order');
  await shot(inv, '20-products-phone');

  // no sideways scrolling on a small phone
  for (const page of [sales, inv, admin]) {
    await page.setViewportSize({ width: 320, height: 700 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320, 'page wider than a small phone');
  }

  assert.deepEqual(errors, []);
  console.log('ALL PASS');
  await browser.close();
})().catch(e => { console.error(e.message, errors); process.exit(1); });
