/* JSON-LD for one page. Inert data rather than executable code, built from
   module-scope constants with no runtime input, so dangerouslySetInnerHTML
   carries no XSS risk here. The site-wide WebSite and Person live in the
   layout; each page adds the entity it is about, linked to them by @id. */
export function JsonLd({ data }: { data: object }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", ...data }) }}
    />
  );
}

export const HOME_ARTICLE = {
  "@type": "TechArticle",
  "@id": "https://swornmail.com/#article",
  url: "https://swornmail.com/",
  isPartOf: { "@id": "https://swornmail.com/#website" },
  headline: "Which operator stands behind this IPv6 connection?",
  description:
    "SwornMail lets a sending operator publish, in DNS, that an IPv6 prefix is one accountable entity staked on its domain. Per-address reputation is impractical across 2^64 addresses, so receivers key reputation on the operator and the observed source /64, or finer.",
  author: { "@id": "https://swornmail.com/#maintainer" },
  license: "https://www.apache.org/licenses/LICENSE-2.0",
  about: [
    { "@type": "Thing", name: "Email authentication" },
    { "@type": "Thing", name: "IPv6 sender reputation" },
  ],
};

export const RECORDS_APP = {
  "@type": "WebApplication",
  "@id": "https://swornmail.com/records/#tool",
  url: "https://swornmail.com/records/",
  name: "SwornMail records generator and checker",
  description:
    "Generate SWORN DNS records, or check a pasted TXT record against the protocol. Runs in the browser and sends nothing anywhere.",
  applicationCategory: "DeveloperApplication",
  operatingSystem: "Any",
  isAccessibleForFree: true,
  isPartOf: { "@id": "https://swornmail.com/#website" },
  author: { "@id": "https://swornmail.com/#maintainer" },
};
