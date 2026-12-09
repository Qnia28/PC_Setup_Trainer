import { SiteHeader } from "../site/SiteHeader";
import projectLicenceUrl from "../../LICENSE?url";
import {
  SETUP_DATA_ACKNOWLEDGEMENTS,
  SFINDER_ACKNOWLEDGEMENTS,
  THIRD_PARTY_LICENCES,
  type Acknowledgement,
} from "./thirdPartyLicences";

function AcknowledgementList({ entries }: { entries: readonly Acknowledgement[] }) {
  return <ul>
    {entries.map((entry) => <li key={entry.name}>
      <h4>{entry.sourceUrl
        ? <a href={entry.sourceUrl} target="_blank" rel="noreferrer">{entry.name}</a>
        : entry.name}</h4>
      <p><strong>{entry.credit}</strong> — {entry.summary}</p>
    </li>)}
  </ul>;
}

export function LicenceApp() {
  return <>
    <SiteHeader active="licence" />
    <main className="licence-shell">
      <header className="licence-intro">
        <span>QNIAPC</span>
        <h1>Licences</h1>
        <p>
          The project licence, setup-data rights, bundled third-party licences,
          and acknowledgements are listed below.
        </p>
      </header>

      <section className="licence-section" aria-labelledby="project-licence-title">
        <h2 id="project-licence-title">QniaPC project licence</h2>
        <p>Copyright © 2026 Kyunia.</p>
        <p>
          QniaPC's project-owned software is licensed under the GNU General Public
          License, version 3 or, at your option, any later version
          {" "}(<strong>GPL-3.0-or-later</strong>), without warranty.
          {" "}<a href={projectLicenceUrl}>Full project licence and scope</a>.
        </p>
        <p>
          The integrated sfinder-wasm project's own source remains under
          {" "}<strong>Apache License 2.0</strong>. Its dependencies and other
          third-party software retain their respective licences and copyright notices.
        </p>
      </section>

      <section className="licence-section" aria-labelledby="setup-rights-title">
        <h2 id="setup-rights-title">Setup database copyright</h2>
        <p>
          Copyright in the setup database's underlying setup content and source
          materials belongs to the respective original authors and rights holders,
          not to QniaPC merely because it includes, transcribes, normalizes, or displays them.
        </p>
        <p>
          The GPL licence for the software does not relicense this content or grant
          permission beyond the rights granted by its original rights holders.
          The setup-data acknowledgements below credit the sources; they are not
          open-content licence grants.
        </p>
      </section>

      <section className="licence-section" aria-labelledby="third-party-title">
        <h2 id="third-party-title">Bundled third-party licences</h2>
        <p className="licence-note">
          Each component retains its own licence and copyright notices.
          {" "}<a href="/licences/sfinder.txt">SFinder and dependency licence texts</a>
          {" · "}<a href="https://github.com/Qnia28/PC_Setup_Trainer/tree/main/vendor/sfinder-wasm/upstream/third_party/source/Eigen-3.4.0">Corresponding Eigen source</a>
          {" · "}<a href="https://github.com/Qnia28/PC_Setup_Trainer/blob/main/vendor/sfinder-wasm/upstream/third_party/source/HiGHS-1.15.1.zip">HiGHS source</a>
        </p>
        <ul className="licence-list">
          {THIRD_PARTY_LICENCES.map((entry) => <li key={entry.name}>
            <h3><a href={entry.sourceUrl} target="_blank" rel="noreferrer">{entry.name}</a></h3>
            <dl>
              <div><dt>Licence</dt><dd>{entry.licence}</dd></div>
              <div><dt>Copyright</dt><dd>{entry.copyright}</dd></div>
            </dl>
          </li>)}
        </ul>
      </section>

      <section className="licence-section" aria-labelledby="acknowledgements-title">
        <h2 id="acknowledgements-title">Acknowledgements</h2>
        <div className="acknowledgement-groups">
          <article>
            <h3>SFinder-related</h3>
            <AcknowledgementList entries={SFINDER_ACKNOWLEDGEMENTS} />
          </article>
          <article>
            <h3>Setup data</h3>
            <AcknowledgementList entries={SETUP_DATA_ACKNOWLEDGEMENTS} />
          </article>
        </div>
      </section>
    </main>
  </>;
}
