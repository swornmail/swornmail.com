import type { MetadataRoute } from "next";

// `output: export` has no server to evaluate a metadata route at request
// time, so Next requires the route to declare itself static explicitly.
export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: "https://swornmail.com/", changeFrequency: "monthly", priority: 1 },
    { url: "https://swornmail.com/records/", changeFrequency: "monthly", priority: 0.8 },
  ];
}
