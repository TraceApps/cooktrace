// Fills the sample kitchen: a recipe box, a stocked pantry its ingredients
// link to, two months of cooking, this week's plan and a shopping list.
// Dates are counted from today, so the demo never looks old.
import { getDb } from '../src/lib/db-native.js';
import { PANTRY_CATEGORIES } from '../src/lib/pantry-categories.js';
import { CtApiNative as api } from './api-local.js';
import { PANTRY, RECIPES, COOKED, SHOPPING } from './samples.js';

const PICTURES = import.meta.glob('./img/*.webp', { eager: true, query: '?url', import: 'default' });
const picture = name => PICTURES[`./img/${name}.webp`] || null;

const pad = n => String(n).padStart(2, '0');
function day(offset) {
  const d = new Date(); d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
const mealOf = name => (/Pancakes|Shakshuka/.test(name) ? 'breakfast' : 'dinner');

export async function seed() {
  localStorage.setItem('wl_localUserName', JSON.stringify('Alex Rivera'));
  localStorage.setItem('wl_setupComplete', 'true');
  localStorage.setItem('ct:pantry:variant-announce-v1', '1'); // news only for older installs

  // What a new server starts with, and the phone doesn't.
  const shelves = {};
  for (const { id, label, icon } of PANTRY_CATEGORIES) shelves[id] = await api.createPantryCategory({ name: label, icon });
  for (const name of new Set(RECIPES.map(r => r[2]))) await api.createRecipeCategory({ name });

  const pantry = {};
  for (const [name, category, quantity, unit, expires] of PANTRY) {
    const key = name.toLowerCase();
    pantry[key] = await api.createPantryItem({ name, category: shelves[category].slug, category_id: shelves[category].id, quantity, unit, in_stock: true, expires_on: day(expires), img_url: picture(`pantry_${key.replace(/ /g, '_')}`) });
  }
  // Two things ran out, so recipes show them as missing.
  for (const gone of ['heavy cream', 'feta']) await api.toggleStock(pantry[gone].id, false);
  const inPantry = name => pantry[name.toLowerCase()] || Object.values(pantry).find(p => p.name.toLowerCase().includes(name.toLowerCase()));

  const categories = Object.fromEntries((await api.getRecipeCategories()).map(c => [c.name, c.id]));
  const recipes = {};
  for (const [name, photo, category, prep, cook, servings, rating, tags, description, items, steps] of RECIPES) {
    recipes[name] = await api.createRecipe({
      name, description, img_url: picture(photo), servings, prep_minutes: prep, cook_minutes: cook, rating, tags,
      category_id: categories[category] || null,
      favorite: ['Spaghetti Carbonara', 'Chicken Tikka Masala', 'Banana Bread'].includes(name),
      ingredients: [{ name: '', items: items.map(([qty, unit, ingredient, note = '']) => {
        const p = inPantry(ingredient);
        return { qty: String(qty), unit, name: ingredient, note, ...(p ? { pantry_item_id: p.id } : {}) };
      }) }],
      steps: steps.map(text => ({ title: '', text })),
    });
  }

  const cooked = (name, date, extra) => api.createDiaryEntry({ recipe_id: recipes[name].id, date, servings: recipes[name].servings, meal_type: mealOf(name), ...extra });
  let n = 0;
  for (let back = 60; back >= 1; back--) {
    if ((back * 7) % 10 < 3) continue; // not every day
    const name = COOKED[n++ % COOKED.length];
    await cooked(name, day(-back), { kind: 'cooked', rating: 4 + (n % 2) });
  }
  for (const [offset, name] of [[0, 'Chicken Tikka Masala'], [1, 'Beef Tacos'], [2, 'Shoyu Ramen'], [3, 'Classic Lasagna'], [5, 'Buttermilk Pancakes']]) {
    await cooked(name, day(offset), { kind: 'planned' });
  }

  for (const [name, quantity, unit, aisle, recipe] of SHOPPING) {
    await api.addShoppingItem({ name, quantity, unit, aisle, pantry_id: pantry[name.toLowerCase()]?.id, recipe_id: recipes[recipe]?.id });
  }

  for (const [name, description, list] of [
    ['Weeknight Dinners', 'On the table in under an hour.', ['Spaghetti Carbonara', 'Beef Tacos', 'Pad Thai', 'Chicken Fried Rice', 'Shoyu Ramen']],
    ['Baking', 'For slow weekends.', ['Banana Bread', 'Chocolate Chip Cookies', 'Apple Crumble Slice', 'Tiramisu']],
  ]) {
    const book = await api.createCookbook({ name, description });
    await api.addRecipesToCookbook(book.id, list.map(r => recipes[r].id));
  }
  await (await getDb()).save();
}
