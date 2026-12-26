import { createContext, useContext } from "react";
import type { Api } from "./api";

/** Filled in by SignedIn, with the API of the person whom the page is about. */
export const PageApi = createContext<Api | null>(null);

/**
 * The API, bound to the person of the page. A tap, a timer or a second step that goes on after the page is gone still
 * has this one, so it can never save something for the next person. Work outside of components gets it handed over.
 */
export function useApi(): Api {
  const api = useContext(PageApi);
  if (!api) throw new Error("useApi needs SignedIn around the page");
  return api;
}
