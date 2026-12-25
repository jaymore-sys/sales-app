# Valencia sales app

Three roles: admin, sales person, inventory manager. A sale counts, and stock
leaves, only after it is approved. Brands: Valencia, Bounce, Crunzzo. Sales people
also claim reimbursements with bills, which the admin approves and marks paid. Products are made
to order: stock is optional, and orders beyond it show as "to produce".

## Server setup (once)
1. Create a MySQL database.
2. Put `sales-config.php` one folder above the web root (never in git):

   ```php
   <?php return [
     'dsn' => 'mysql:host=localhost;dbname=DATABASE;charset=utf8mb4',
     'user' => 'USER', 'pass' => 'PASSWORD',
     'setup_key' => 'a long random string',
   ];
   ```
3. Open the site and create the admin with that setup key. Tables are created automatically.

The site deploys from `main` with no build step.

## Tests
Use a throwaway database: the tests drop its tables.

    php tests/core_test.php
    php tests/api_test.php
    node tests/e2e.js        # see the comment at the top of the file

`TEST_DSN`, `TEST_USER`, `TEST_PASS` override the database.
