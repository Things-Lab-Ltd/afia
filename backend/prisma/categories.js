// The two-level category tree. Used by seed.js and by scripts/categories-sql.js (for pasting into a
// hosted database's SQL editor). Change it here, then rerun both.
const CATEGORIES = {
  "Fashion": ["Fabrics", "Clothing", "Shoes", "Bags", "Jewellery and accessories", "Tailoring"],
  "Phones and electronics": ["Phones and tablets", "Computers", "Accessories", "TVs and audio", "Repairs"],
  "Home and furniture": ["Furniture", "Kitchenware", "Home decor", "Bedding"],
  "Building materials": ["Cement and blocks", "Tiles", "Plumbing", "Electrical", "Paint", "Doors and windows"],
  "Food and groceries": ["Foodstuff", "Provisions", "Drinks", "Bakery", "Fresh produce"],
  "Health and beauty": ["Cosmetics", "Hair", "Pharmacy", "Perfumes"],
  "Auto": ["Spare parts", "Tyres", "Car accessories"],
  "Office and school": ["Stationery", "Books", "Printing"],
  "Baby and kids": ["Baby items", "Toys", "School uniforms"],
  "Agriculture": ["Seeds and fertiliser", "Farm tools", "Livestock feed"],
};

module.exports = { CATEGORIES };
