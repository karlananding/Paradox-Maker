import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Terms of Service — Paradox Maker",
  description: "Terms of Service for Paradox Maker, operated by Gunu Kim.",
};

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-stone-900">
        {n}. {title}
      </h2>
      <div className="flex flex-col gap-3 text-[15px] leading-relaxed text-stone-700">{children}</div>
    </section>
  );
}

export default function TermsPage() {
  return (
    <main className="flex flex-1 flex-col">
      <article className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-6 py-16 sm:py-24">
        <header className="flex flex-col gap-3">
          <Link href="/" className="text-xs font-medium uppercase tracking-[0.2em] text-stone-400 hover:text-stone-900">
            ← Paradox Maker
          </Link>
          <h1 className="text-4xl font-extrabold tracking-tight text-stone-900 sm:text-5xl">
            Terms of Service for Paradox Maker
          </h1>
          <p className="text-sm text-stone-500">Last Updated: December 1, 2026</p>
          <p className="text-[15px] leading-relaxed text-stone-700">
            Paradox Maker (the &ldquo;Service&rdquo;) is operated by Gunu Kim (&ldquo;the Owner&rdquo;). By accessing or
            using the Service, you agree to these Terms of Service. If you do not agree, do not use the Service.
          </p>
        </header>

        <Section n={1} title="Intellectual Property Ownership">
          <p>
            All source code, software architecture, UI/UX design, visual design, trademarks, names, and logos, as well
            as all proprietary system prompts, prompt structures, generation pipelines, and workflows used by the
            Service, are the exclusive property of Gunu Kim and are protected by copyright and other intellectual
            property laws.
          </p>
          <p>
            No ownership rights are transferred to you by using the Service. All rights not expressly granted in these
            Terms are reserved by Gunu Kim.
          </p>
        </Section>

        <Section n={2} title="Prohibition on AI Scraping and Bulk Extraction">
          <p>You may not, and may not permit or assist anyone else to:</p>
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              access the Service with automated means, including bots, scrapers, crawlers, spiders, or scripts, except
              for standard search-engine indexing permitted by the Service&rsquo;s robots.txt file;
            </li>
            <li>perform bulk or systematic extraction, collection, or downloading of the Service&rsquo;s outputs or data;</li>
            <li>reverse engineer, decompile, or disassemble the Service or attempt to derive its source code;</li>
            <li>
              attempt to extract, reveal, or reconstruct the Service&rsquo;s system prompts, instructions, or internal
              workflows, including through prompt injection;
            </li>
            <li>
              use any outputs, patterns, structures, or other content from the Service to train, fine-tune, distill,
              benchmark, or evaluate any artificial intelligence or machine learning model or system;
            </li>
            <li>circumvent or interfere with rate limits, access controls, or other security measures.</li>
          </ul>
        </Section>

        <Section n={3} title="Permitted Use">
          <p>
            Gunu Kim grants you a limited, personal, non-exclusive, non-transferable, revocable license to access and
            use the Service solely for personal, educational, and portfolio-evaluation purposes, such as reviewing the
            Service as part of a hiring process.
          </p>
          <p>Any commercial use, redistribution, or resale of the Service or its outputs requires prior written permission.</p>
        </Section>

        <Section n={4} title="Rate Limits and Fair Use">
          <p>
            To keep the Service available for everyone, requests are rate-limited. Requests that exceed these limits
            may be refused, and access may be suspended for activity that appears automated or abusive.
          </p>
        </Section>

        <Section n={5} title="AI-Generated Content">
          <p>
            The Service uses third-party AI models to generate text and images. Outputs may be inaccurate, incomplete,
            or similar to existing works, and are provided for exploration only. References to existing paradoxes,
            laws, or search results are informational and are not verified claims.
          </p>
          <p>
            Do not submit confidential, proprietary, or personally identifiable information into the Service, as user
            inputs are processed via third-party AI APIs.
          </p>
        </Section>

        <Section n={6} title="Disclaimer and Limitation of Liability">
          <p>
            The Service is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;, without warranties of any kind. To
            the fullest extent permitted by law, Gunu Kim is not liable for any indirect, incidental, or consequential
            damages arising from your use of the Service.
          </p>
        </Section>

        <Section n={7} title="Termination and Changes">
          <p>
            Gunu Kim may suspend or terminate access to the Service at any time for violations of these Terms. These
            Terms may be updated from time to time, and the &ldquo;Last Updated&rdquo; date above will reflect the latest
            version. Continued use of the Service after changes means you accept the updated Terms.
          </p>
        </Section>

        <Section n={8} title="Governing Law">
          <p>
            These Terms are governed by and construed in accordance with the laws of the State of New Jersey, United
            States, without regard to its conflict of law principles. Any disputes arising under or in connection with
            these Terms shall be subject to the exclusive jurisdiction of the state and federal courts located in New
            Jersey.
          </p>
        </Section>

        <Section n={9} title="Data and Privacy">
          <p>
            Paradox Maker does not store your inputs or results in a database, and has no user accounts. Each request
            is sent to Google&rsquo;s Gemini API to generate results, and is processed under Google&rsquo;s API terms.
            Operational error logs may briefly include technical error details but not your inputs.
          </p>
        </Section>
      </article>
    </main>
  );
}
