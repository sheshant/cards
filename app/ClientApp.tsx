"use client";

import dynamic from "next/dynamic";

// Sign-in, sound and the live game only run in the browser.
const Taash = dynamic(() => import("./Taash"), { ssr: false });

export default function ClientApp() {
  return <Taash />;
}
