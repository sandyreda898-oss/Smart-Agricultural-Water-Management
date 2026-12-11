# AgriSmart

Arabic-first agricultural marketplace and operations prototype.

## Experience

The public homepage lets visitors explore marketplace goods and the order workflow. Purchasing and private workflows require authentication.

Four role-specific workspaces are included:

- **Farmer:** product listings with stock and images, orders and complaints.
- **Customer:** approved farmer listings, marketplace search and filters, favorites, cart, checkout, orders, delivery tracking and complaints.
- **Driver:** online/offline availability, delivery offers, accept/decline, assigned delivery status updates, driver reviews and complaints.
- **Admin:** KPI overview, charts, users, product and pickup-location approval, delivery pricing, driver assignment, review reports, complaints and CSV reports.

Plant-diagnosis, crop-monitoring, and irrigation prototypes are not part of the active AgriSmart experience. Their implementation remains preserved for possible extraction into a separate agricultural-services project; the current marketplace does not expose plant-diagnosis or water-management backend routes.

## Farmer product listings

Farmer listings are stored in the existing SQLite `products` table. New listings and material edits require Admin approval before they appear in the customer marketplace. Product images are signature-checked and stored under `data/product-images`; orders continue to reference the original product IDs and save the purchased name and unit for order history.

Database startup setup adds product metadata, category tables, and delivery-order snapshot fields without dropping existing rows. The Demo Mode database remains separate from the application database.

Run the focused product workflow tests with:

```bash
npm test
```

## Student-project delivery workflow

1. A farmer submits one primary pickup area and address from **Pickup location**.
2. An Admin approves the farmer's pickup details and sets a fixed delivery fee for each Egyptian governorate.
3. During checkout, the customer selects a governorate, enters a delivery area and address, and sees the products subtotal, a separate fee for each farmer order, and the final total before confirmation. Checkout is disabled when the selected governorate has no configured fee.
4. An eligible driver registers a vehicle type, goes online, and can accept or decline available orders. The Admin can assign or reassign an order until a driver accepts it.
5. The full customer address is shown to the customer, Admin, and assigned driver—not to other drivers viewing offers. Customers can review a driver after delivery; product reviews remain separate.

Each new farmer order saves its selected governorate and fixed delivery-fee snapshot; later Admin fee changes do not alter existing orders. Existing orders retain their original totals. The legacy kilometer-pricing columns remain in the database for compatibility but are no longer used by the active interface or checkout. Live GPS and real-time notifications are not implemented.

## Run

```bash
npm install
npm run dev
```

Then open the local URL printed by the server (normally `http://127.0.0.1:5173`).

See `START_HERE.txt` for demo accounts and details.

## Visual direction

The project retains the original AgriSmart editorial/agricultural identity while using a lighter green palette and a controlled orange accent. There is no hero video, 3D hero rotation, or animated logo. The original static farm hero has been restored, with a small animated orange navbar indicator and subtle scroll reveal transitions.
