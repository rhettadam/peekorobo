import type { ReactNode } from "react";
import { Anchor, Text, Title } from "@mantine/core";
import { LearningRateChart, WinProbabilityChart } from "../blog/AceCharts";
import { Equation } from "../components/Equation";
import type { BlogPostMeta } from "../blog/posts";

function P({ children }: { children: ReactNode }) {
  return (
    <Text className="blog-p" size="md">
      {children}
    </Text>
  );
}

function H({ id, children }: { id: string; children: ReactNode }) {
  return (
    <Title order={2} id={id} className="blog-h">
      {children}
    </Title>
  );
}

function Notes({ items }: { items: Array<[string, ReactNode]> }) {
  return (
    <dl className="blog-notes">
      {items.map(([tex, text]) => (
        <div key={tex}>
          <dt>
            <Equation tex={tex} />
          </dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AceBlog({ post }: { post: BlogPostMeta }) {
  return (
    <article className="blog-article">
      <Text size="sm" c="dimmed">
        {post.topic} · {post.date}
      </Text>
      <Title order={1} mt={6} mb="sm">
        {post.title}
      </Title>
      <P>
        ACE (Adjusted Contribution Estimate) estimates how many points a team contributes to its
        alliance. It is the rating used for team rankings and match predictions on Peekorobo.
      </P>
      <P>
        Like OPR, EPA, and xP, ACE is measured in points. A team with an ACE of 42 is expected to
        contribute about 42 points. An alliance of teams rated 40, 35, and 28 is projected to
        score 103 points before fouls.
      </P>

      <nav className="blog-toc" aria-label="On this page">
        <a href="#how-ace-works">How ACE works</a>
        <a href="#other-ratings">OPR, EPA, and xP</a>
        <a href="#breaking-down-the-score">Breaking down the score</a>
        <a href="#before-the-season">Before the season</a>
        <a href="#after-a-match">After a match</a>
        <a href="#predicting-matches">Predicting matches</a>
        <a href="#win-probability">Win probability</a>
        <a href="#bonus-ranking-points">Bonus ranking points</a>
        <a href="#playoffs">Playoffs</a>
        <a href="#limitations">Limitations</a>
        <a href="#parameters">Parameters and implementation</a>
      </nav>

      <H id="how-ace-works">How ACE works</H>
      <P>
        Most FRC scoring data is reported at the alliance level, so estimating individual robot
        contributions requires some assumptions.
      </P>
      <P>
        ACE estimates autonomous, teleop, and endgame contributions separately and adds them
        together.
      </P>
      <Equation block tex={String.raw`\mathrm{ACE} = A + T + E`} />
      <P>
        <Equation tex="A" /> is auto, <Equation tex="T" /> is teleop, and <Equation tex="E" /> is
        endgame. Ratings are expressed in points regardless of how many matches a team has played.
        Uncertainty is accounted for in win predictions.
      </P>
      <P>
        An alliance’s predicted score is the sum of its team ratings.
      </P>
      <Equation block tex={String.raw`\hat{s}_{\mathrm{red}} = \mathrm{ACE}_1 + \mathrm{ACE}_2 + \mathrm{ACE}_3`} />

      <H id="other-ratings">OPR, EPA, and xP</H>
      <P>
        ACE is closest to{" "}
        <Anchor href="https://www.statbotics.io/blog/epa" target="_blank" rel="noopener noreferrer">
          EPA
        </Anchor>{" "}
        and{" "}
        <Anchor href="https://www.match13.com/" target="_blank" rel="noopener noreferrer">
          xP
        </Anchor>
        . All three keep a points rating that updates after each match, and an alliance score is
        the sum of the three ratings.{" "}
        <Anchor href="https://www.thebluealliance.com/opr" target="_blank" rel="noopener noreferrer">
          OPR
        </Anchor>{" "}
        fits team contributions to the matches already played at one event. ACE is in points for
        the current game. xP is shown on a smaller scale, so an xP and an ACE are different
        numbers.
      </P>

      <H id="breaking-down-the-score">Breaking down the score</H>
      <P>
        Foul points and score adjustments are removed before updating ACE. This avoids crediting
        robots for points awarded through opponent penalties.
      </P>
      <Equation
        block
        tex={String.raw`s^{\setminus f} = \max(s - f_{\mathrm{foul}} - f_{\mathrm{adjust}},\, 0)`}
      />
      <P>
        Auto and endgame scores come from The Blue Alliance score breakdown. Teleop is the
        remaining adjusted score.
      </P>
      <Equation
        block
        tex={String.raw`T_{\mathrm{alliance}} = s^{\setminus f} - A_{\mathrm{alliance}} - E_{\mathrm{alliance}}`}
      />
      <P>
        Endgame scoring uses the tower points in 2026 and the corresponding endgame fields in
        earlier seasons.
      </P>
      <P>
        Some scoring actions can be attributed to individual robots. In 2026, for example, the
        score breakdown identifies each robot’s tower climbs.
      </P>
      <P>
        ACE splits auto and endgame into individual and shared contributions. Teleop is entirely
        shared.
      </P>
      <Equation block tex={String.raw`A = A_{\mathrm{shared}} + A_{\mathrm{robot}}`} />
      <P>
        In 2026, an auto climb is worth 15 individual points, while endgame climbs are worth 10,
        20, or 30. Earlier seasons use their own individual scoring actions. Remaining points are
        treated as shared scoring.
      </P>

      <H id="before-the-season">Before the season</H>
      <P>
        Past performance provides a useful starting estimate, especially before teams have played
        their first event.
      </P>
      <P>
        ACE uses ratings from the previous three seasons, skipping 2021 and seasons without stored
        ratings. Each rating is converted to a z-score to account for differences in scoring
        between games.
      </P>
      <Equation block tex={String.raw`z = \frac{\mathrm{ACE} - \mu / 3}{\sigma}`} />
      <P>
        <Equation tex={String.raw`\mu`} /> is the season’s average no-foul alliance score, and
        <Equation tex={String.raw`\sigma`} /> is its standard deviation. A z-score of zero
        represents an average robot.
      </P>
      <P>
        Recent seasons receive more weight. Missing ratings use a prior of about −0.64, and the
        blended history is pulled toward that prior to account for changes between seasons.
      </P>
      <Equation
        block
        tex={String.raw`\begin{aligned} z_{\mathrm{hist}} &= (0.70 z_1 + 0.286 z_2 + 0.145 z_3 \\ &\quad + w_{\mathrm{miss}} z_{\star}) / 1.131 \end{aligned}`}
      />
      <Equation block tex={String.raw`z = (1 - 0.364)\, z_{\mathrm{hist}} + 0.364\, z_{\star}`} />
      <Notes
        items={[
          ["z_1", "The team’s newest earlier season with a rating."],
          ["z_2,\\, z_3", "The next earlier seasons, when the team has them."],
          ["w_{\\mathrm{miss}}", "The weight of any of the three slots missing from the team’s history. That weight is applied to the prior."],
          ["z_{\\star}", "The below average prior, about −0.64."],
        ]}
      />
      <P>
        Teams with no historical ratings use a separate rookie prior of approximately −0.47.
      </P>
      <P>
        The resulting z-score is converted into points using the new season’s scoring
        distribution.
      </P>
      <Equation block tex={String.raw`\mathrm{ACE}_0 = \frac{\mu}{3} + \sigma z`} />
      <P>
        For example, a rookie starts at about 36 ACE in a season with an average alliance score of
        150 and a standard deviation of 30.
      </P>
      <P>
        Starting ACE is divided among phases using the current season’s scoring distribution, or
        evenly if no phase data exists. Individual ratings start at the season’s average for those
        actions.
      </P>

      <H id="after-a-match">After a match</H>
      <P>
        Matches are processed chronologically, with ratings and win probabilities saved before
        each update.
      </P>
      <P>
        After each match, ACE updates ratings based on the difference between predicted and
        observed phase scores.
      </P>
      <P>
        The learning rate decreases as teams play more qualification matches. This allows ratings
        to respond quickly early in the season and become more stable over time.
      </P>
      <LearningRateChart />
      <P>
        ACE also accounts for a portion of the opponent’s scoring error to give some credit for
        defensive performance.
      </P>
      <Equation
        block
        tex={String.raw`e = \frac{e_{\mathrm{own}} - 0.2\, e_{\mathrm{opp}}}{1.2}`}
      />
      <Notes
        items={[
          ["e_{\\mathrm{own}}", "Observed phase score minus the alliance prediction, after the error has been limited."],
          ["e_{\\mathrm{opp}}", "The same error for the other alliance."],
          ["0.2", "The margin weight. A larger value would treat the match more like a pure score margin."],
        ]}
      />
      <P>
        The adjusted error is divided equally among alliance partners and scaled by each team’s
        learning rate.
      </P>
      <Equation block tex={String.raw`\Delta = \lambda(n) \cdot \frac{e}{3}`} />
      <Equation block tex={String.raw`\lambda(0) = 0.423`} />
      <Equation block tex={String.raw`\lambda(n) = 0.423 + (0.061 - 0.423)\frac{n}{60}`} />
      <Equation block tex={String.raw`\lambda(n) = 0.061 \quad (n \ge 60)`} />
      <P>
        <Equation tex="n" /> is the number of qualification matches already played. Individual
        auto and endgame ratings update toward the robot’s observed points, with a minimum of
        zero. Their learning rate decreases from about 0.60 to 0.12 over three matches.
      </P>
      <Equation
        block
        tex={String.raw`\begin{aligned} A_{\mathrm{robot}}' &= \max\bigl(0,\, A_{\mathrm{robot}} \\ &\quad + \lambda_r(n)\,(a - A_{\mathrm{robot}})\bigr) \end{aligned}`}
      />
      <P>
        Phase errors are clipped between −0.31 and 2.42 season standard deviations to limit the
        effect of unusual matches.
      </P>
      <P>
        Consider the red alliance from earlier. Teams A, B, and C have played 10, 4, and 1
        qualification matches. Their predicted auto score is 35, consisting of 16 individual and
        19 shared points.
      </P>
      <P>
        Red scores 46 auto points, including a 15-point climb by Team A. Its shared score of 31
        exceeds the prediction by 12. Blue finishes 4 points below its shared auto prediction.
        Red’s adjusted error is
      </P>
      <Equation block tex={String.raw`e = \frac{12 - 0.2(-4)}{1.2} = 10.67`} />
      <P>
        Each robot receives 3.56 points of error before applying its learning rate. Their shared
        auto ratings increase by approximately 1.29, 1.42, and 1.48 points, respectively.
      </P>
      <P>
        Individual ratings update separately. Team A’s expected 8 climb points increase to 8.85
        after scoring 15. Teams B and C score zero, so their individual ratings fall from 6 to
        5.27 and from 2 to 1.12. The remaining phases update using the same approach.
      </P>

      <H id="predicting-matches">Predicting matches</H>
      <P>
        Match scores are predicted by adding the pre-match ACE ratings of each alliance. For the
        running example, red is projected to score 103 points and blue 101.
      </P>
      <P>
        Predictions exclude fouls. Match pages show ratings before the match, while team pages
        show the latest ratings.
      </P>

      <H id="win-probability">Win probability</H>
      <P>
        A 20-point predicted lead is more convincing when the teams have played several events
        than when their ratings are based mostly on preseason estimates.
      </P>
      <P>
        ACE uses a logistic curve to convert the predicted margin into a win probability,
        accounting for the season’s scoring spread and rating uncertainty.
      </P>
      <Equation
        block
        tex={String.raw`\begin{aligned} p_{\mathrm{red}} &= \frac{1}{1 + \exp(-k\, m - w_{\mathrm{skill}})} \\ m &= \frac{\hat{s}_{\mathrm{red}} - \hat{s}_{\mathrm{blue}}}{\sigma} \end{aligned}`}
      />
      <P>
        <Equation tex="m" /> is the normalized score margin, and <Equation tex="k" /> controls the
        steepness of the curve. Each team’s uncertainty decreases with matches played. The average
        uncertainty of all six teams flattens the curve, as do higher predicted scores.
      </P>
      <Equation block tex={String.raw`u_i = \frac{1}{1 + n_i / 1.028}`} />
      <Equation block tex={String.raw`k = \frac{2.374}{1 + 0.372 \cdot \bar{u}}`} />
      <WinProbabilityChart />
      <P>
        With a season spread of 30 points, a 20-point favorite has about a 76% chance of winning
        before any team has played, compared with 83% after each has played 24 qualification
        matches.
      </P>
      
      <P>
        <Equation tex={String.raw`w_{\mathrm{skill}}`} /> adjusts for teams that win more or less
        often than expected. It starts at zero and updates by about 0.006 times the surprise in
        each result. It affects win probability without changing ACE.
      </P>
      <P>
        In the stored 2026 results, ACE correctly predicted 79.3% of 24,312 matches, with a Brier
        score of 0.143. The 2026 season was held out when tuning the model. Across stored seasons,
        favorites with at least a 75% predicted probability won about 85% of their matches. More
        results are available on the insights pages.
      </P>

      <H id="bonus-ranking-points">Bonus ranking points</H>
      <P>
        Bonus ranking points are modeled separately for qualification matches from 2016 onward.
      </P>
      <P>
        Each bonus has a season base rate, initialized at 30% with a prior weight of 30 alliances.
        Teams have individual deviations from that rate. Alliance probabilities are limited to
        1–99%.
      </P>
      <Equation block tex={String.raw`p_{\mathrm{alliance}} = b + d_1 + d_2 + d_3`} />
      <Equation block tex={String.raw`p_{\mathrm{team}} = \frac{b}{3} + d`} />
      <P>
        Initial team deviations depend on ACE relative to the average ACE seen so far. Before any
        ratings have been seen, deviations start at zero.
      </P>
      <Equation
        block
        tex={String.raw`d = 0.75\left(\frac{\mathrm{ACE}}{\overline{\mathrm{ACE}}} - 1\right)\frac{b}{3}`}
      />
      <P>
        After each qualification match, deviations update toward the observed result. The update
        uses one third of the alliance error for the first seven matches, decreasing to one fifth
        after twelve. Expected ranking points combine win and bonus probabilities. Wins are worth
        two RP before 2025 and three from 2025 onward.
      </P>
      <Equation
        block
        tex={String.raw`\mathrm{xRP} = r_{\mathrm{win}}\, p_{\mathrm{win}} + p_{\mathrm{RP1}} + p_{\mathrm{RP2}} + \cdots`}
      />

      <H id="playoffs">Playoffs</H>
      <P>
        Playoff updates use a weight of approximately 0.76 for ACE and win skill. They do not
        increase the qualification match count used by the learning rate.
      </P>

      <H id="limitations">Limitations</H>
      <P>
        Shared scoring updates divide credit equally among alliance partners. This can
        overestimate a struggling robot or underestimate one that carries its alliance.
      </P>
      <P>
        Defense is partially captured through the opponent’s scoring error, with credit shared
        among alliance partners.
      </P>
      <P>
        ACE cannot directly identify breakdowns, defensive assignments, or differences in
        performance between specific alliance partners.
      </P>
      <P>
        Early ratings can fluctuate as new results replace preseason estimates. Later ratings are
        more stable, so major improvements between events may take several matches to appear.
      </P>

      <H id="parameters">Parameters and implementation</H>
      <P>
        The model was tuned on the 2023–2025 seasons, with 2026 held out for evaluation. Exact
        parameter values are listed below.
      </P>
      <div className="blog-table-wrap">
        <table className="blog-table">
          <thead>
            <tr>
              <th>Constant</th>
              <th>Value</th>
              <th>What it does</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Early learning rate</td>
              <td>0.42253237309692987</td>
              <td>Share of a robot’s phase error applied before it has played a qualification match</td>
            </tr>
            <tr>
              <td>Late learning rate</td>
              <td>0.060869565217391265</td>
              <td>Share applied once a team has already played 60 qualification matches</td>
            </tr>
            <tr>
              <td>Playoff weight</td>
              <td>0.7562809447976131</td>
              <td>Playoff updates count for less than qualification updates</td>
            </tr>
            <tr>
              <td>Margin weight</td>
              <td>0.2</td>
              <td>How much the opponent’s error offsets an alliance’s own error</td>
            </tr>
            <tr>
              <td>Year weights</td>
              <td>0.7, 0.28635758368674974, 0.14548549404193717</td>
              <td>Weights on the newest, middle, and oldest earlier ratings</td>
            </tr>
            <tr>
              <td>Year carry</td>
              <td>0.36445058845190925</td>
              <td>How far the blended history is pulled back toward the prior</td>
            </tr>
            <tr>
              <td>History prior</td>
              <td>−0.6416625775689055</td>
              <td>The below average z-score used for missing history and for year carry</td>
            </tr>
            <tr>
              <td>Rookie z-score</td>
              <td>−0.47231627464087894</td>
              <td>Starting point for a team with no earlier season</td>
            </tr>
            <tr>
              <td>Robot learning rate</td>
              <td>0.5984347826086956 to 0.12065217391304345</td>
              <td>Individual auto and endgame learning rate, settled after 3 qualification matches</td>
            </tr>
            <tr>
              <td>Win curve</td>
              <td>2.373765910333257</td>
              <td>Base steepness of the win probability curve</td>
            </tr>
            <tr>
              <td>Uncertainty</td>
              <td>0.3717391304347823, 1.028035429665981</td>
              <td>How much an inexperienced field flattens the win curve, and how fast that fades</td>
            </tr>
            <tr>
              <td>Score level power</td>
              <td>0.375</td>
              <td>How much a high predicted score flattens the win curve</td>
            </tr>
            <tr>
              <td>Win skill step</td>
              <td>0.005869565217391289</td>
              <td>How far a surprising result moves a team’s win skill</td>
            </tr>
            <tr>
              <td>Error clip</td>
              <td>−0.31σ to 2.4217391304347826σ</td>
              <td>Limits how far one match can move a phase rating</td>
            </tr>
            <tr>
              <td>RP prior</td>
              <td>0.30, weight 30</td>
              <td>Starting bonus ranking point base rate, counted as 30 alliances</td>
            </tr>
            <tr>
              <td>RP seed</td>
              <td>0.75</td>
              <td>How far ACE, relative to the field, moves a team’s first ranking point deviation</td>
            </tr>
          </tbody>
        </table>
      </div>
      <P>
        Season scoring statistics are initialized using the first 100 played matches. Later
        matches use only completed matches. If phase data is unavailable, the total scoring error
        is spread across phases. Missing individual fields leave individual ratings unchanged and
        use the full phase score for the shared update.
      </P>
      <P>
        The rating history includes offseason matches, while season insights exclude offseason and
        preseason matches from record tables. Final season ratings are converted to z-scores for
        the following season.
      </P>
      <P>
        The rating walk and win probability are in <code>pipeline/model/rating.py</code>. The phase
        split and individual robot points are in <code>pipeline/model/phases.py</code>. Bonus
        ranking points are in <code>pipeline/model/rp.py</code>. Season order, history, and the
        stored ratings are in <code>pipeline/compute/season.py</code>. Match data comes from{" "}
        <Anchor href="https://www.thebluealliance.com/" target="_blank" rel="noopener noreferrer">
          The Blue Alliance
        </Anchor>
        .
      </P>
      
    </article>
  );
}
