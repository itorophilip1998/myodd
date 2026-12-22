import { publicMetadata } from '@/lib/public-seo';
import type { Metadata } from 'next';
import { MODE_ODDS } from '@myodd/shared';
import { LegalPage } from '@/components/LegalPage';

export const metadata: Metadata = publicMetadata('/terms', 'Terms of Service · MyOdd', 'Terms of Service for MyOdd — SportyBet booking-code generation and football tools.');

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" eyebrow="LEGAL">
      <p>
        These Terms of Service (“Terms”) govern your use of myOdd (the “Service”), including our website,
        booking-code tools, prediction features, and related accounts. By accessing or using myOdd, you agree
        to these Terms. If you do not agree, do not use the Service.
      </p>

      <h2>1. Who we are</h2>
      <p>
        myOdd is a software product that helps users explore SportyBet-style slip ideas, generate shareable
        booking codes, and review prediction-oriented information. Contact: <a href="mailto:myodd@support.org">myodd@support.org</a>.
      </p>

      <h2>2. Eligibility and responsible use</h2>
      <ul>
        <li>You must be at least 18 years old (or the legal age for gambling in your jurisdiction, if higher).</li>
        <li>You are responsible for complying with local laws on betting and online gambling.</li>
        <li>Gamble responsibly. Predictions and generated codes are not guarantees of outcomes or profit.</li>
        <li>Always confirm any bet, odds, and availability on SportyBet (or the bookmaker you use) before staking money.</li>
      </ul>

      <h2>3. Not a bookmaker</h2>
      <p>
        myOdd is not a betting operator, sportsbook, or payment processor. We do not accept stakes, settle bets,
        or hold customer funds. SportyBet and other bookmakers are independent third parties with their own terms.
      </p>

      <h2>4. Accounts</h2>
      <p>
        Some features (for example saving collections) require an account. You must provide accurate information,
        keep your credentials secure, and notify us of unauthorized use. We may suspend or terminate accounts that
        abuse the Service or violate these Terms.
      </p>

      <h2 id="modes">5. Modes and risk bands</h2>
      <p>
        When you create tickets, you may choose a mode. Modes guide target ticket odds and per-game odds bands.
        They do not guarantee hits, returns, or that SportyBet will accept a booking code. Higher-risk modes can
        produce longer or more volatile tickets.
      </p>

      <p>Ticket odds are the combined decimal odds of all selections, multiplied together. Per-selection limits apply to each individual pick. For example, three selections at 1.50 each produce total odds of approximately 3.38. A mode describes construction rules, not a measured chance of winning.</p>
      <h3 id="mode-over15-machine">Over 1.5 Machine</h3>
      <p>Vedic Lahiri whole-sign chart at kickoff for the home ground. Only <strong>Aries rising</strong> games are eligible. Defaults to <strong>this week</strong>; you may choose another day or date range. Prefer Over 1.5 goals; if that price is under <strong>1.11</strong>, take Over 2.5 instead. Builds up to <strong>10 tickets</strong> at combined odds <strong>4–6</strong>. The same game is never repeated on another ticket in one generation. Each selection stays between <strong>1.10 and 1.22</strong>. Typed or saved markets, odds, and counts do not override the internal plan. A short-priced selection can still lose.</p>
      <h3 id="mode-goals-desk-v2">Goals Desk v2</h3>
      <p>Zi Wei, Omikuji, Lenormand and the desk vote Yes. For Over 1.5, <strong>all 4</strong> must say Yes, <strong>plus</strong> Zi Wei / Omikuji / Lenormand all Yes on Over 2.5 (pace), and Omikuji lot <strong>吉</strong> is skipped. For Over 2.5, <strong>all 4</strong> must say Yes (also skips <strong>吉</strong>). Defaults to <strong>that calendar day</strong>; you may choose another day or a date range. If Over 1.5 is priced <strong>1.09–1.13</strong>, take Asian Over 2 instead — that pick still belongs on the Over 1.5 ticket. If Over 1.5 is priced <strong>1.14–1.22</strong>, take Over 1.5. Over 2.5 is taken only when all-4 agree and the price is at most <strong>1.40</strong>. The Over 1.5 lane (Over 1.5 and Asian Over 2) is never mixed with Over 2.5. Over 1.5 lane tickets stay at combined odds <strong>3–5</strong>; Over 2.5 tickets stay at <strong>4–6</strong> (overall band 3–6). Builds up to <strong>10 tickets</strong>. When a single day does not have enough games, the next day and then the next two days are included automatically. Typed or saved markets, odds, and counts do not override the internal plan. A short-priced selection can still lose.</p>
      <h3 id="mode-ggsp-v11">GGSP v1.1</h3>
      <p><strong>Gematria Goal Signature Protocol</strong> v1.1. Chaldean digital root on the combined home and away names (SportyBet labels are expanded to <strong>Flashscore</strong> spellings where known) — only <strong>CLEAN</strong> roots <strong>7–8</strong> (toxic totals <strong>54</strong> and <strong>62</strong> are skipped). HARD and SOFT toxic leagues are never ticketed. Market is <strong>Over 1.5</strong>, or <strong>Asian Over 2</strong> when Over 1.5 is priced <strong>1.09–1.12</strong>. Defaults to <strong>that calendar day</strong>; you may choose another day or a date range. Builds up to <strong>10 tickets</strong> at combined odds <strong>3–4</strong>. The same game is never repeated on another ticket in one generation. Each selection stays between <strong>1.10 and 1.25</strong>. Typed or saved markets, odds, and counts do not override the internal plan. A short-priced selection can still lose.</p>
      <h3 id="mode-investor">Investor Mode</h3>
      <p>Recommended starting point for lower odds, with system-built tickets. You choose a match day or date range. Markets include the exclusive list (excluded goals, cards, corners, goals, double chance — no tackles or goal kicks) plus Statsman options (BTTS, shots, team Over 0.5, clean sheet, 1/over 2.5, win either half). <strong>Statsman</strong> ranks and gates every leg; Investor keeps the <strong>3–6</strong> ticket mix with legs <strong>1.10–1.30</strong> (corners, shots/SOT, 1·over/2·over up to <strong>1.38</strong>). Filters improve selection quality; they do not guarantee wins. Typed or saved markets, odds, ticket counts and game counts do not override the internal plan. A short-priced selection can still lose.</p>
      <h3 id="mode-gambler">Gambler Mode</h3>
      <p>Medium relative risk, targeting combined odds <strong>{MODE_ODDS.GAMBLER.minimum}–{MODE_ODDS.GAMBLER.maximum}</strong>. Each selection is <strong>1.10–1.30</strong> (corners, shots/SOT, 1·over/2·over up to <strong>1.38</strong>). Same markets and Statsman scoring as Investor; Gambler keeps the 6.1–20 ticket mix. Options are hidden. Shortages are reported when a target cannot be filled. Every required accumulator selection must succeed for the ticket to win under the bookmaker’s settlement rules.</p>
      <h3 id="mode-japa">Japa Mode</h3>
      <p>High relative risk, targeting combined odds <strong>{MODE_ODDS.JAPA.minimum}–{MODE_ODDS.JAPA.maximum}</strong>, with individual selections between <strong>1.10 and 1.35</strong>. Same <strong>Statsman</strong> pick gates as Investor/Gambler (raw 1X2 is not ticketed). Combining selections increases the ways an accumulator can fail. Expect frequent losses; a high potential return does not establish a high probability of success.</p>
      <h3 id="mode-lagos-life">Lagoslife Mode</h3>
      <p>The highest target range, beginning at <strong>{MODE_ODDS.LAGOS_LIFE.minimum}</strong> combined odds with <strong>no maximum ticket odds</strong>. You can set any Min from that floor. Individual selections stay between <strong>1.10 and 1.35</strong> unless a higher Min needs a higher per-game ceiling to pack under SportyBet’s 20-leg share cap. Same <strong>Statsman</strong> pick gates as Investor/Gambler (raw 1X2 is not ticketed). This is highly speculative and can require many selections. Frequent losses are possible. Do not treat generated codes as an income plan or use money needed for essential expenses.</p>
      <h3 id="mode-basketball">Basketball Mode</h3>
      <p>Basketball-only tickets from SportyBet (<strong>sr:sport:2</strong>). Options cover <strong>Winner (incl. overtime)</strong>, <strong>Handicap (incl. overtime)</strong>, and <strong>Total points</strong>. Combined ticket odds stay within <strong>{MODE_ODDS.BASKETBALL.minimum}–{MODE_ODDS.BASKETBALL.maximum}</strong>. Each selection stays between <strong>1.10 and 1.50</strong>. Ranking uses an odds-based basketball scorer (not Statsman or football engines). Outcomes are not guaranteed.</p>
      <h3>How mode settings are applied</h3>
      <ul>
        <li>Investor and Gambler modes accept a match day or date range. They use the exclusive market list plus Statsman ticket options, ranked by the Statsman engine. Ticket count, games per ticket, and odds stay inside the selected mode’s fixed band. Options for those controls are hidden, and prompt text does not change them.</li>
        <li>For Japa and Lagoslife, select a mode on Create, then use Min and Max in Options to set the ticket-odds range. Japa stays within 20.01–100 with legs ≤1.35. Lagoslife accepts any Min from 100 up, and raises the per-game ceiling only when that Min cannot pack at 1.35 under SportyBet’s 20-leg share cap. Both modes use the same Statsman pick gates as Investor/Gambler (raw 1X2 is not ticketed).</li>
        <li>On Japa and Lagoslife, explicit mode and market choices take precedence over conflicting prompt instructions, within Statsman-allowed markets. Selected markets restrict the available choices; without manual markets, your prompt guides market selection among gated options.</li>
        <li>Inside one collection, the same pick (match, market, outcome, and line) is not placed on more than one ticket. A match may appear on another ticket only with a different option. If the match day cannot fill the request without a repeat, fewer tickets are returned.</li>
        <li>Available fixtures, markets, selection limits, pinned picks, and diversification rules may prevent the requested number of tickets or target odds from being achieved. The service may return fewer tickets with an explanation.</li>
        <li>Provider availability and prices are checked during code creation, but they may change afterward. Confirm the actual selections and current odds with the bookmaker before using a code.</li>
        <li>“Lower”, “medium”, and “high” describe relative product settings. They are not calibrated win probabilities or guarantees. myOdd creates booking codes and does not place bets.</li>
      </ul>

      <h2>6. Generated codes and content</h2>
      <ul>
        <li>Codes, rankings, and predictions are informational aids based on available odds, models, and your inputs.</li>
        <li>Markets expire, odds move, and bookmakers may reject or alter tickets. myOdd is not liable for those changes.</li>
        <li>Editing or regenerating from a code creates a new collection/request; we do not alter upstream bookmaker bookings.</li>
        <li>Do not use the Service for fraud, scraping abuse, or any unlawful purpose.</li>
      </ul>

      <h2>7. Intellectual property</h2>
      <p>
        The myOdd name, branding, UI, and software are owned by myOdd or its licensors. You retain rights to content
        you submit; you grant us a license to process it to provide the Service.
      </p>

      <h2>8. Disclaimers</h2>
      <p>
        THE SERVICE IS PROVIDED “AS IS” AND “AS AVAILABLE.” TO THE FULLEST EXTENT PERMITTED BY LAW, WE DISCLAIM
        WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND NON-INFRINGEMENT. We do not warrant
        uninterrupted or error-free operation, accurate predictions, or successful betting outcomes.
      </p>

      <h2>9. Limitation of liability</h2>
      <p>
        To the fullest extent permitted by law, myOdd and its operators are not liable for any indirect, incidental,
        special, consequential, or punitive damages, or for lost profits, lost stakes, or data loss arising from your
        use of the Service. Our aggregate liability for claims relating to the Service is limited to the greater of
        (a) fees you paid us for the Service in the three months before the claim, or (b) USD 50.
      </p>

      <h2>10. Privacy</h2>
      <p>
        How we handle personal data is described in our <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>, which forms part of
        these Terms.
      </p>

      <h2>11. Changes</h2>
      <p>
        We may update these Terms. Continued use after changes become effective constitutes acceptance. Material
        updates will be reflected by the effective date on this page.
      </p>

      <h2>12. Contact</h2>
      <p>
        Questions about these Terms: <a href="mailto:myodd@support.org">myodd@support.org</a>.
      </p>
    </LegalPage>
  );
}
