import type { Metadata } from "next";
import { Rail } from "../rail";
import { OG_IMAGE } from "../og";
import { JsonLd, RECORDS_APP } from "../json-ld";
import { RecordsTool } from "./records-tool";
import "./records.css";

const title = "Records | SwornMail";
const description = "Generate SWORN DNS records or check a pasted TXT record against the protocol. The tool runs in your browser and sends nothing anywhere.";

export const metadata: Metadata = {
  title, description, alternates: { canonical: "/records/" },
  openGraph: { title, description, type: "website", url: "/records/", images: [OG_IMAGE] },
};

export default function RecordsPage() {
  return (
    <>
      <JsonLd data={RECORDS_APP} />
      <a href="#main" className="skip">Skip to content</a>
      <div className="frame">
        <Rail records />
        <main id="main" className="content">
          <div className="sheet records-sheet">
            <div className="intro">
              <h1>Records</h1>
              <p className="definition">Generate the DNS records for your mail infrastructure, or check a TXT record before you publish it.</p>
              <p className="privacy">
                This tool runs in your browser and sends nothing anywhere. For
                what every tag means and what makes a record malformed, see the{" "}
                <a href="https://swornmail.dev/records/">record reference</a>.
              </p>
            </div>
            <noscript>Enable JavaScript to generate and check records locally.</noscript>
            <RecordsTool />
          </div>
        </main>
      </div>
    </>
  );
}
