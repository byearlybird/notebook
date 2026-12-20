// One file an icon: the package's index holds every icon, some 1,500 modules, which the tests of
// what imports this file would load too.
import { AcornIcon } from "@phosphor-icons/react/dist/csr/Acorn";
import { AvocadoIcon } from "@phosphor-icons/react/dist/csr/Avocado";
import { BeerSteinIcon } from "@phosphor-icons/react/dist/csr/BeerStein";
import { BirdIcon } from "@phosphor-icons/react/dist/csr/Bird";
import { BoneIcon } from "@phosphor-icons/react/dist/csr/Bone";
import { BowlFoodIcon } from "@phosphor-icons/react/dist/csr/BowlFood";
import { BowlSteamIcon } from "@phosphor-icons/react/dist/csr/BowlSteam";
import { BreadIcon } from "@phosphor-icons/react/dist/csr/Bread";
import { CakeIcon } from "@phosphor-icons/react/dist/csr/Cake";
import { CarrotIcon } from "@phosphor-icons/react/dist/csr/Carrot";
import { CheeseIcon } from "@phosphor-icons/react/dist/csr/Cheese";
import { CherriesIcon } from "@phosphor-icons/react/dist/csr/Cherries";
import { CoffeeIcon } from "@phosphor-icons/react/dist/csr/Coffee";
import { CookieIcon } from "@phosphor-icons/react/dist/csr/Cookie";
import { CookingPotIcon } from "@phosphor-icons/react/dist/csr/CookingPot";
import { CowIcon } from "@phosphor-icons/react/dist/csr/Cow";
import { EggIcon } from "@phosphor-icons/react/dist/csr/Egg";
import { FishIcon } from "@phosphor-icons/react/dist/csr/Fish";
import { ForkKnifeIcon } from "@phosphor-icons/react/dist/csr/ForkKnife";
import { GrainsIcon } from "@phosphor-icons/react/dist/csr/Grains";
import { HamburgerIcon } from "@phosphor-icons/react/dist/csr/Hamburger";
import { IceCreamIcon } from "@phosphor-icons/react/dist/csr/IceCream";
import { LeafIcon } from "@phosphor-icons/react/dist/csr/Leaf";
import { MartiniIcon } from "@phosphor-icons/react/dist/csr/Martini";
import { OnigiriIcon } from "@phosphor-icons/react/dist/csr/Onigiri";
import { OrangeIcon } from "@phosphor-icons/react/dist/csr/Orange";
import { PepperIcon } from "@phosphor-icons/react/dist/csr/Pepper";
import { PintGlassIcon } from "@phosphor-icons/react/dist/csr/PintGlass";
import { PizzaIcon } from "@phosphor-icons/react/dist/csr/Pizza";
import { PopcornIcon } from "@phosphor-icons/react/dist/csr/Popcorn";
import { ShrimpIcon } from "@phosphor-icons/react/dist/csr/Shrimp";
import { TeaBagIcon } from "@phosphor-icons/react/dist/csr/TeaBag";
import { WineIcon } from "@phosphor-icons/react/dist/csr/Wine";
import type { Icon } from "@phosphor-icons/react";

/** The keys are the ones the api Worker picks from (apps/api/src/ai/meal-icon.ts). */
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

function shownIconKey(key: string | null | undefined): MealIconKey {
  return key != null && isMealIconKey(key) ? key : "fork-knife";
}

export { isMealIconKey, MEAL_ICONS, shownIconKey };
export type { MealIconKey };
