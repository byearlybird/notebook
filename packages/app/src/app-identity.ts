/**
 * What the shared shell calls the app in its copy. `name` is the app's name,
 * such as "Meals"; `data` is a plural noun for what it keeps, such as "recipes"
 * or "routines and workouts", read as "your recipes" and "your recipes stay".
 */
export type AppIdentity = { readonly name: string; readonly data: string };
