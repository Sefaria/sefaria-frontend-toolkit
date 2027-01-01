// Entry for the self-contained browser module only. Components reject clients
// created by another copy of the client code, so pages need this copy's factory.
export * from "./index.js";
export { createSefariaClient } from "@sefaria/api-client";
