/**
 * What the shared shell calls the app in its copy. `name` is the app's name,
 * such as "Plates"; `data` is a plural noun for what it keeps, such as "meals",
 * read as "your meals" and "your meals stay".
 */
export type AppIdentity = { readonly name: string; readonly data: string };
