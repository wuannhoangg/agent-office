import { CHANGELOG_REPO_URL, creditedContributors } from '../../changelogData.js';
import { PixelIcon, type PixelIconName } from '../../components/ui/PixelIcon.js';
import { PixelText } from '../../components/ui/PixelText.js';
import type { SettingsPageProps } from '../settingsEnv.js';

/** This fork's own repository. */
const AGENT_OFFICE_REPO_URL = 'https://github.com/wuannhoangg/agent-office';

/** About's part of the office. */
export interface AboutEnv {
  /** The running version ('' until the server says). */
  version: string;
}

/** Where About sends people, in order. */
const LINKS: ReadonlyArray<{ label: string; href: string; icon?: PixelIconName }> = [
  { label: 'Upstream: Pixel Agents', href: CHANGELOG_REPO_URL },
  { label: 'Agent Office on GitHub', href: AGENT_OFFICE_REPO_URL },
];

/**
 * About: not a page of rows. Centred, top to bottom: the project's wordmark
 * (the banner's, `.about-logo`), the running version, a word of thanks, the
 * links out (upstream Pixel Agents, this project on GitHub) and everyone the
 * changelogs credit (changelogData's `creditedContributors`), each a link to
 * their profile. The category draws no title of its own here (`ownHeading`):
 * the wordmark is the page's heading.
 */
export function AboutPage({ env }: SettingsPageProps) {
  const { version } = env.about;
  const contributors = creditedContributors();
  return (
    <div
      data-testid="about"
      className="flex flex-col items-center gap-14 pt-20 pb-16 px-16 text-center"
    >
      <h2 className="about-logo m-0">Agent Office</h2>
      {version && (
        <span data-testid="about-version" aria-label={`Version ${version}`}>
          <PixelText text={`v${version}`} scale={3} className="text-text-muted" />
        </span>
      )}
      <p className="m-0 text-base leading-tight max-w-380">
        Agent Office is a fork of Pixel Agents by Pablo De Lucca (MIT licence) and is being
        developed with the help of the community. We hope you enjoy playing it, and we&apos;re open
        to any feedback.
      </p>
      <nav aria-label="Agent Office links" className="flex flex-wrap justify-center gap-8">
        {LINKS.map(({ label, href, icon }) => (
          <a
            key={label}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="about-link inline-flex items-center gap-6 py-2 px-12 text-base no-underline"
          >
            {icon && <PixelIcon name={icon} />}
            {label}
          </a>
        ))}
      </nav>
      <section
        aria-labelledby="about-contributors"
        className="flex flex-col items-center gap-6 pt-6"
      >
        <h3 id="about-contributors" className="m-0 text-lg font-normal text-accent-bright">
          Contributors
        </h3>
        <ul
          data-testid="about-contributors"
          className="m-0 p-0 list-none flex flex-wrap justify-center gap-x-12 gap-y-2 max-w-420"
        >
          {contributors.map(({ name, url }) => (
            <li key={name} className="text-sm">
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-text hover:text-accent-bright no-underline"
              >
                {name}
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
