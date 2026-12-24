"use client";

import { useEffect, useState } from "react";
import { api } from "./api";
import type { AuthOptions } from "./types";

// Which ways to log in are on (from the API, so there's one place to configure them).
// Asked once per page load.
let cached: Promise<AuthOptions> | null = null;
const OFF: AuthOptions = { google: null, emailCodes: false, phoneCodes: false };

export function useAuthOptions() {
  const [options, setOptions] = useState<AuthOptions | null>(null);
  useEffect(() => {
    let alive = true;
    cached ??= api<AuthOptions>("/api/auth/options").catch(() => {
      cached = null;
      return OFF;
    });
    cached.then((o) => alive && setOptions(o));
    return () => {
      alive = false;
    };
  }, []);
  return options;
}
