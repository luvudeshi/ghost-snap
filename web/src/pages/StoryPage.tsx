import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { loadIndex, loadPlay } from '../data/loadPlay'
import { type KaggleReport, type Report, fmt, int, isNum, pct, useModelJson } from '../data/reports'
import type { PlayData, PlayIndexEntry } from '../data/types'
import { HeroStage } from '../hero/HeroStage'
import { Telestrator } from '../hero/Telestrator'
import '../hero/story.css'
import { latestSubmission } from '../lib/evidence'
import { focusGap, pooledCoverage, storyScore, suggestCloser } from '../lib/story'
import { formatPts } from '../lib/whatifDelta'
import { PlayDiagram } from '../ui/PlayDiagram'

const CANDIDATES = 12

/** The featured play: the index entry flagged `story`, else the best of a few downfield passes. */
function useFeaturedPlay(): { play: PlayData | null; entry: PlayIndexEntry | null; error: string | null } {
  const [play, setPlay] = useState<PlayData | null>(null)
  const [entry, setEntry] = useState<PlayIndexEntry | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    loadIndex()
      .then(async (idx) => {
        const flagged = idx.find((e) => e.story)
        if (flagged) {
          if (live) setEntry(flagged)
          return loadPlay(flagged.id)
        }
        const pool = idx.filter((e) => (e.pass_result === 'C' || e.pass_result === 'I') && (e.depth ?? 0) >= 8)
        const ids = (pool.length ? pool : idx).slice(0, CANDIDATES).map((e) => e.id)
        const plays = await Promise.all(ids.map((id) => loadPlay(id).catch(() => null)))
        const ok = plays.filter((p): p is PlayData => !!p)
        if (!ok.length) throw new Error('no plays could be loaded')
        const best = ok.reduce((a, b) => (storyScore(b) > storyScore(a) ? b : a))
        if (live) setEntry(idx.find((e) => e.id === `${best.meta.game_id}_${best.meta.play_id}`) ?? null)
        return best
      })
      .then((p) => live && setPlay(p))
      .catch((e: Error) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [])
  return { play, entry, error }
}

/** The What-If teaser: the play where the "Try this" move cuts the completion chance the most (index order). */
function useTeaserPlay(): { play: PlayData | null; preview: PlayIndexEntry['try_this'] | null } {
  const [out, setOut] = useState<{ play: PlayData | null; preview: PlayIndexEntry['try_this'] | null }>({ play: null, preview: null })
  useEffect(() => {
    let live = true
    loadIndex()
      .then(async (idx) => {
        const e = idx.find((x) => x.try_this && Number.isFinite(x.try_this.dp_complete) && x.try_this.dp_complete < 0)
        if (!e) return
        const p = await loadPlay(e.id)
        if (live) setOut({ play: p, preview: e.try_this ?? null })
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])
  return out
}

/** True while the element is at least partly on screen and the tab is visible. */
function useOnScreen<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null)
  const [on, setOn] = useState(true)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let inView = true
    const update = () => setOn(inView && !document.hidden)
    const io = new IntersectionObserver(([e]) => {
      inView = e.isIntersecting
      update()
    })
    io.observe(el)
    document.addEventListener('visibilitychange', update)
    return () => {
      io.disconnect()
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  return [ref, on]
}

export default function StoryPage() {
  const { play, entry, error } = useFeaturedPlay()
  const preview = entry?.try_this && Number.isFinite(entry.try_this.dp_complete) ? entry.try_this : null
  const rep = useModelJson<Report>('report.json')
  const kag = useModelJson<KaggleReport>('kaggle.json')
  const [heroRef, heroOn] = useOnScreen<HTMLElement>()

  const focus = play ? focusGap(play) : undefined
  const tease = useTeaserPlay()
  const tPlay = tease.play ?? play
  const tPreview = tease.play ? tease.preview : preview
  const closer = tPlay ? suggestCloser(tPlay, 2, tPreview?.nfl_id) : null
  const closerP = closer && tPlay?.players.find((p) => p.nfl_id === closer.nfl_id)
  const m = play?.meta

  return (
    <div className="story2">
      <section className="hero2" ref={heroRef}>
        <div className="hero-stage">
          <HeroStage play={play} focusId={focus?.nfl_id ?? null} paused={!heroOn} />
          <Telestrator name={focus ? lastName(focus.name) : null} />
        </div>
        <div className="hero-scrim" />
        <div className="hero-copy">
          <h1>
            <span data-text="Where should">Where should</span>
            <span data-text="he have been?">he have been?</span>
          </h1>
          <p className="hero-lede">
            Ghost Snap learns where a league-average defender runs once the ball is thrown. That path is his <b className="ghost-word">ghost</b>. Watch it beside the
            real player, then move a defender and re-run the play.
          </p>
          <div className="cta-row">
            <Link className="btn primary btn-lg" to="/what-if">
              Move a defender
            </Link>
            <Link className="btn btn-lg" to="/theater">
              Watch real plays
            </Link>
          </div>
        </div>
        {m && (
          <div className="lower-third-2" aria-live="off">
            <div className="l3-tag">Replay</div>
            <div className="l3-body">
              <b>
                {m.offense} vs {m.defense}
              </b>
              <span>
                Week {m.week ?? '—'}, Q{m.quarter} {m.game_clock}. {resultLine(m.pass_result, m.ball_land.x - m.los_x)} Slowed to 60%. Cyan figures are the ghosts
                {focus ? `; the yellow loop follows ${focus.name}.` : '.'}
              </span>
            </div>
          </div>
        )}
        {error && <div className="hero-error">Could not load the featured play: {error}</div>}
        <a className="scroll-cue" href="#story-ghost" aria-label="Scroll to the explanation">
          <span />
        </a>
      </section>

      <div className="story-flow">
        {play && focus && (
          <section className="beat beat-split" id="story-ghost">
            <div className="beat-copy">
              <h2>
                {focus.realToBall < focus.ghostToBall
                  ? `${focus.name} beat his ghost to the ball by ${fmt(focus.ghostToBall - focus.realToBall, 1)} yards.`
                  : `${focus.name} finished ${fmt(focus.realToBall - focus.ghostToBall, 1)} yards behind his ghost.`}
              </h2>
              <p>{play.meta.description}</p>
              <p>
                When the ball arrived, the real {focus.position} was <b className="tele-word">{fmt(focus.realToBall, 1)} yd</b> from the catch point. His ghost, which started
                from exactly the same spot at the throw, got to <b className="ghost-word">{fmt(focus.ghostToBall, 1)} yd</b>.{' '}
                {focus.realToBall < focus.ghostToBall ? 'He closed better than a typical defender would have.' : 'A typical defender would have been closer.'}
              </p>
              <p>
                Add that up over a season and you get each defender’s <Link to="/ghosts">Closing Over Ghost</Link>: how much ground he makes up compared with the model.
              </p>
            </div>
            <figure className="beat-figure">
              <PlayDiagram play={play} focusId={focus.nfl_id} frame="focus" label={`${focus.name} and his ghost converging on the catch point`} />
              <figcaption>
                <span>
                  <i className="k-real" /> Real defender
                </span>
                <span>
                  <i className="k-ghost" /> Ghost
                </span>
                <span>
                  <i className="k-off" /> Offense
                </span>
                <span>
                  <i className="k-ball" /> Catch point
                </span>
              </figcaption>
            </figure>
          </section>
        )}

        <section className="beat">
          <div className="beat-copy narrow">
            <h2>Tested on games it never saw.</h2>
            <p>
              The model trained on weeks 1–14 of the 2023 season. Every number here comes from weeks 17 and 18
              {isNum(rep.data?.n_test_plays) ? ` (${int(rep.data?.n_test_plays)} passes)` : ''}, held back until the end.
            </p>
          </div>
          <HorizonRace report={rep.data} />
          <FactRow report={rep.data} kaggle={kag.data} />
        </section>

        {tPlay && closer && (
          <section className="beat beat-split flip">
            <figure className="beat-figure">
              <PlayDiagram play={tPlay} variant="whatif" move={{ id: closer.nfl_id, to: closer.to }} label="The defender nearest the catch point, moved two yards toward it at the throw" />
            </figure>
            <div className="beat-copy">
              <h2>Move one defender two yards. The play re-runs.</h2>
              <p>
                Drag {closerP ? `${closerP.name} (${closerP.position})` : 'the nearest defender'} toward the catch point at the throw. The model re-simulates every
                defender in coverage right in your browser, in about a second, and gives you a new completion probability and expected points.
                {tPreview && tPreview.nfl_id === closer.nfl_id && (
                  <>
                    {' '}
                    On this play ({tPlay.meta.offense} vs {tPlay.meta.defense}), that one move changes the chance of a completion by{' '}
                    <b className="tele-word">{formatPts(tPreview.dp_complete)}</b>.
                  </>
                )}
              </p>
              <div className="cta-row">
                <Link className="btn primary btn-lg" to="/what-if">
                  Open the What-If Lab
                </Link>
              </div>
            </div>
          </section>
        )}

        <section className="beat finale">
          <h2>Every defender has a ghost. Go find yours.</h2>
          <div className="cta-row center">
            <Link className="btn primary btn-lg" to="/ghosts">
              See the defender rankings
            </Link>
            <Link className="btn btn-lg" to="/evidence">
              Read the evidence
            </Link>
          </div>
        </section>
        <footer className="story-credit">
          Data: NFL Big Data Bowl 2026 (NFL Next Gen Stats via Kaggle), CC BY-NC 4.0, non-commercial use. Expected points fit on nflverse play-by-play (CC BY 4.0). Players:
          Quaternius Universal Animation Library (CC0). Built for the AQX Sports Analytics Data Bowl 5.0. Not affiliated with the NFL.
        </footer>
      </div>
    </div>
  )
}

const lastName = (n: string) => n.split(' ').slice(-1)[0]

function resultLine(r: string | undefined, depth: number): string {
  const yd = `${Math.round(Math.abs(depth))} yards downfield`
  if (r === 'IN') return `Intercepted ${yd}.`
  if (r === 'C') return `Caught ${yd}.`
  if (r === 'I') return `Incomplete, thrown ${yd}.`
  return `Thrown ${yd}.`
}

const BUCKETS: Array<{ key: string; label: string }> = [
  { key: '1-5', label: 'First half-second' },
  { key: '6-10', label: '0.5–1 s' },
  { key: '11-15', label: '1–1.5 s' },
  { key: '16-25', label: '1.5–2.5 s' },
  { key: '26-64', label: 'Past 2.5 s' },
]

/** Error by time since the throw: the model vs "keep running the way you were". */
function HorizonRace({ report }: { report?: Report }) {
  const h = report?.rmse_by_horizon as Record<string, { ghostnet?: number; cv?: number }> | undefined
  const rows = BUCKETS.map((b) => ({ ...b, g: h?.[b.key]?.ghostnet, cv: h?.[b.key]?.cv })).filter((r) => isNum(r.g) && isNum(r.cv)) as Array<{
    key: string
    label: string
    g: number
    cv: number
  }>
  if (!rows.length) return <div className="race skeleton-block" />
  const max = Math.max(...rows.map((r) => r.cv))
  const g = report?.rmse?.ghostnet
  const cv = report?.rmse?.constant_velocity
  return (
    <figure className="race">
      <figcaption>
        <b>Typical miss, in yards, by time since the throw</b>
        <span>
          <i className="sw-model" /> Ghost Snap
        </span>
        <span>
          <i className="sw-base" /> Players keep running the way they were
        </span>
      </figcaption>
      <div className="race-rows">
        {rows.map((r) => (
          <div className="race-row" key={r.key}>
            <span className="race-label">{r.label}</span>
            <div className="race-bars">
              <div className="bar base" style={{ width: `${(r.cv / max) * 100}%` }}>
                <em>{fmt(r.cv, 1)}</em>
              </div>
              <div className="bar model" style={{ width: `${(r.g / max) * 100}%` }}>
                <em>{fmt(r.g, 1)}</em>
              </div>
            </div>
          </div>
        ))}
      </div>
      {isNum(g) && isNum(cv) && (
        <p className="race-total">
          Over the whole flight the model misses by <b className="tele-word">{fmt(g, 2)} yd</b> on average, against {fmt(cv, 2)} yd for the simple guess: {fmt(cv / g, 1)} times
          closer.
        </p>
      )}
    </figure>
  )
}

function FactRow({ report, kaggle }: { report?: Report; kaggle?: KaggleReport }) {
  const latest = latestSubmission(kaggle?.submissions).latest
  const ref = kaggle?.leaderboard_reference
  const cov80 = pooledCoverage(report?.conformal, 80)
  const cf = report?.counterfactual?.closer
  return (
    <div className="facts">
      {latest && isNum(latest.private_rmse) && (
        <div className="fact">
          <b>{fmt(latest.private_rmse, 3)}</b>
          <p>
            Official score on the NFL Big Data Bowl 2026 prediction benchmark (lower is better
            {isNum(ref?.first_place) ? `; the winner of ${int(ref?.teams)} teams scored ${fmt(ref?.first_place, 3)}` : ''}).
          </p>
        </div>
      )}
      {isNum(cov80) && (
        <div className="fact">
          <b>{pct(cov80, 0)}</b>
          <p>of real positions landed inside the model’s 80% uncertainty zones, so the clouds you see mean what they say.</p>
        </div>
      )}
      {isNum(cf?.share_p_complete_moved_expected_way) && (
        <div className="fact">
          <b>{pct(cf?.share_p_complete_moved_expected_way, 0)}</b>
          <p>of {int(cf?.n)} test plays got harder to complete when we moved the nearest defender two yards closer, as football says they should.</p>
        </div>
      )}
      <Link className="facts-more" to="/evidence">
        Every test, including what doesn’t work yet
      </Link>
    </div>
  )
}
