// Vite replaces this constant for the hosted build. Node-based seed scripts use local fixtures.
declare const __CAMPUS_HOSTED__: boolean;
export const hosted = typeof __CAMPUS_HOSTED__ !== "undefined" && __CAMPUS_HOSTED__;
