import { createContext } from "react";
import type { NetworkContextValue } from "./types.js";

export const NetworkContext = createContext<NetworkContextValue | null>(null);
