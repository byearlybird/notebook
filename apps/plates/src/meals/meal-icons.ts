import {
  AcornIcon,
  AvocadoIcon,
  BeerSteinIcon,
  BirdIcon,
  BoneIcon,
  BowlFoodIcon,
  BowlSteamIcon,
  BreadIcon,
  CakeIcon,
  CarrotIcon,
  CheeseIcon,
  CherriesIcon,
  CoffeeIcon,
  CookieIcon,
  CookingPotIcon,
  CowIcon,
  EggIcon,
  FishIcon,
  ForkKnifeIcon,
  GrainsIcon,
  HamburgerIcon,
  IceCreamIcon,
  LeafIcon,
  MartiniIcon,
  OnigiriIcon,
  OrangeIcon,
  PepperIcon,
  PintGlassIcon,
  PizzaIcon,
  PopcornIcon,
  ShrimpIcon,
  TeaBagIcon,
  WineIcon,
} from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";

/**
 * The icons a meal's thumbnail can show, under the keys the ai Worker picks
 * from (apps/ai/src/meal-icon.ts, which says what food each stands for). A
 * meal stores its key.
 */
const MEAL_ICONS = {
  fish: FishIcon,
  shrimp: ShrimpIcon,
  onigiri: OnigiriIcon,
  bird: BirdIcon,
  cow: CowIcon,
  bone: BoneIcon,
  hamburger: HamburgerIcon,
  bread: BreadIcon,
  pepper: PepperIcon,
  pizza: PizzaIcon,
  leaf: LeafIcon,
  carrot: CarrotIcon,
  avocado: AvocadoIcon,
  "bowl-steam": BowlSteamIcon,
  "bowl-food": BowlFoodIcon,
  "cooking-pot": CookingPotIcon,
  egg: EggIcon,
  cheese: CheeseIcon,
  grains: GrainsIcon,
  orange: OrangeIcon,
  cherries: CherriesIcon,
  nut: AcornIcon,
  cookie: CookieIcon,
  cake: CakeIcon,
  "ice-cream": IceCreamIcon,
  popcorn: PopcornIcon,
  coffee: CoffeeIcon,
  "tea-bag": TeaBagIcon,
  "pint-glass": PintGlassIcon,
  "beer-stein": BeerSteinIcon,
  wine: WineIcon,
  martini: MartiniIcon,
  "fork-knife": ForkKnifeIcon,
} satisfies Record<string, Icon>;

type MealIconKey = keyof typeof MEAL_ICONS;

function isMealIconKey(key: string): key is MealIconKey {
  return Object.hasOwn(MEAL_ICONS, key);
}

/**
 * The key to show for a meal's stored one: the plain fork and knife for a meal
 * with none yet, or with one only a newer version of the app knows.
 */
function shownIconKey(key: string | null | undefined): MealIconKey {
  return key != null && isMealIconKey(key) ? key : "fork-knife";
}

export { isMealIconKey, MEAL_ICONS, shownIconKey };
export type { MealIconKey };
