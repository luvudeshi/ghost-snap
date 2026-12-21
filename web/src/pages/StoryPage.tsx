import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { loadIndex, loadPlay } from '../data/loadPlay'
import { type KaggleReport, type Report, fmt, int, isNum, pct, useModelJson } from '../data/reports'
import type { PlayData, PlayIndexEntry } from '../data/types'
import { latestSubmission } from '../lib/evidence'
import { formatPts } from '../lib/whatifDelta'
import { focusGap, pooledCoverage, storyScore, suggestCloser } from '../lib/story'
import { PlayDiagram } from '../ui/PlayDiagram'

/** Candidate plays scanned for the featured ghost-vs-real moment (each file is ~50 KB). */
const CANDIDATES = 12

/** Picks the featured play: an index entry flagged `story`, else the best of a few downfield passes. */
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

/** Fades children in once they scroll into view (CSS transition, no animation library). */
function Reveal({ children, className = '', delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setShown(true)
          io.disconnect()
        }
      },
      { rootMargin: '0px 0px -8% 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <div ref={ref} className={`reveal-css ${shown ? 'in' : ''} ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  )
}

export default function StoryPage() {
  const { play, entry, error } = useFeaturedPlay()
  const preview = entry?.try_this && Number.isFinite(entry.try_this.dp_complete) ? entry.try_this : null
  const rep = useModelJson<Report>('report.json')
  const kag = useModelJson<KaggleReport>('kaggle.json')

  const focus = play ? focusGap(play) : undefined
  const closer = play ? suggestCloser(play, 2, preview?.nfl_id) : null
  const closerName = closer && play?.players.find((p) => p.nfl_id === closer.nfl_id)
  const title = play ? `${play.meta.offense} vs ${play.meta.defense} · Week ${play.meta.week ?? '—'} · Q${play.meta.quarter} ${play.meta.game_clock}` : ''

  return (
    <div className="content story">
      <div className="content-inner">
        {/* 1 · The question */}
        <section className="story-hero">
          <div>
            <Reveal>
              <span className="eyebrow">AQX Data Bowl 5.0 · NFL Big Data Bowl 2026 tracking</span>
              <h1>
                Once the ball is in the air, where should every defender <em>have been</em>?
              </h1>
            </Reveal>
            <Reveal delay={120}>
              <p className="lede">
                Ghost Snap learns how a league-average defense moves while a pass is in flight. It draws that defense as <b className="ghost-word">ghosts</b> beside the real one,
                then lets you move a defender and re-run the play.
              </p>
            </Reveal>
            <Reveal delay={220}>
              <div className="cta-row">
                <Link className="btn primary" to="/what-if">
                  Move a defender
                </Link>
                <Link className="btn" to="/theater">
                  Watch real plays
                </Link>
              </div>
            </Reveal>
          </div>
          <Reveal delay={150} className="story-figure glass">
            {play ? (
              <PlayDiagram play={play} focusId={focus?.nfl_id} label={`Top-down replay of ${title}: real defenders in white, model ghosts in cyan`} />
            ) : (
              <div className="figure-wait">{error ? `Could not load a play: ${error}` : <div className="skeleton" style={{ width: '60%' }} />}</div>
            )}
            <div className="figure-key">
              <span>
                <i className="k-real" /> Real defender
              </span>
              <span>
                <i className="k-ghost" /> Ghost (league-average)
              </span>
              <span>
                <i className="k-off" /> Offense
              </span>
              <span>
                <i className="k-ball" /> Catch point
              </span>
            </div>
          </Reveal>
        </section>

        {/* 2 · Ghost vs real on a real play */}
        {play && focus && (
          <section className="story-beat story-split">
            <div>
              <Reveal>
                <span className="eyebrow">01 · Ghost vs real · {title}</span>
                <h2>
                  At the catch, {focus.name} was <em>{fmt(focus.gap, 1)} yd</em> from his ghost.
                </h2>
              </Reveal>
              <Reveal delay={100}>
                <p className="body">
                  {play.meta.description} When the ball arrived, the real {focus.position} was {fmt(focus.realToBall, 1)} yd from the catch point; the model’s league-average ghost,
                  starting from the same spot at the throw, got to {fmt(focus.ghostToBall, 1)} yd.{' '}
                  {focus.realToBall < focus.ghostToBall ? 'He closed better than a typical defender would have.' : 'A typical defender would have been closer.'} Averaged over a
                  season, that difference is <Link to="/ghosts">Closing Over Ghost</Link>.
                </p>
              </Reveal>
            </div>
            <Reveal delay={120} className="story-figure glass">
              <PlayDiagram play={play} focusId={focus.nfl_id} frame="focus" label={`${focus.name} and his ghost converging on the catch point`} />
            </Reveal>
          </section>
        )}

        {/* 3 · Headline numbers */}
        <section className="story-beat">
          <Reveal>
            <span className="eyebrow">02 · Can you trust it?</span>
            <h2>Tested on weeks the model never saw.</h2>
          </Reveal>
          <div className="story-numbers">
            <Headline report={rep.data} kaggle={kag.data} />
          </div>
          <Reveal>
            <p className="fine">
              Read live from the evaluation files. <Link to="/evidence">See every test, including what does not work yet →</Link>
            </p>
          </Reveal>
        </section>

        {/* 4 · What-If teaser */}
        {play && closer && (
          <section className="story-beat story-split">
            <Reveal className="story-figure glass">
              <PlayDiagram
                play={play}
                variant="whatif"
                move={{ id: closer.nfl_id, to: closer.to }}
                label="The defender nearest the catch point, moved two yards toward it at the throw"
              />
            </Reveal>
            <div>
              <Reveal>
                <span className="eyebrow">03 · What if?</span>
                <h2>
                  Move one defender <em>two yards</em>. The play re-runs.
                </h2>
              </Reveal>
              <Reveal delay={100}>
                <p className="body">
                  Drag {closerName ? `${closerName.name} (${closerName.position})` : 'the nearest defender'} toward the catch point at the throw, and the model re-simulates every
                  modelled player in your browser: new paths, a new completion probability and new expected points.
                  {preview && preview.nfl_id === closer.nfl_id && (
                    <>
                      {' '}
                      On this play that one move changes P(complete) by <b>{formatPts(preview.dp_complete)}</b>.
                    </>
                  )}
                  {isNum(rep.data?.counterfactual?.closer?.share_p_complete_moved_expected_way) && (
                    <>
                      {' '}
                      Across {int(rep.data?.counterfactual?.closer?.n)} test plays, moving the nearest defender closer lowered P(complete) in{' '}
                      <b>{pct(rep.data?.counterfactual?.closer?.share_p_complete_moved_expected_way)}</b> of them.
                    </>
                  )}
                </p>
              </Reveal>
              <Reveal delay={180}>
                <div className="cta-row">
                  <Link className="btn primary" to="/what-if">
                    Open the What-If Lab
                  </Link>
                </div>
              </Reveal>
            </div>
          </section>
        )}

        {/* 5 · Close */}
        <section className="story-end">
          <Reveal>
            <h2>
              See every defender’s <em>ghost</em>.
            </h2>
            <div className="cta-row center">
              <Link className="btn primary" to="/what-if">
                Try the What-If Lab
              </Link>
              <Link className="btn" to="/theater">
                Enter the Play Theater
              </Link>
            </div>
          </Reveal>
        </section>
      </div>
    </div>
  )
}

function Headline({ report, kaggle }: { report?: Report; kaggle?: KaggleReport }) {
  const g = report?.rmse?.ghostnet
  const cv = report?.rmse?.constant_velocity
  const latest = latestSubmission(kaggle?.submissions).latest
  const ref = kaggle?.leaderboard_reference
  const cov80 = pooledCoverage(report?.conformal, 80)
  const cf = report?.counterfactual?.closer
  const items: Array<{ k: string; v: string; sub: string } | null> = [
    isNum(g)
      ? { k: 'Position error', v: `${fmt(g, 3)} yd`, sub: isNum(cv) ? `test RMSE vs ${fmt(cv, 3)} yd for constant velocity (${fmt(cv / g, 1)}× lower)` : 'test RMSE' }
      : null,
    latest && isNum(latest.private_rmse)
      ? {
          k: 'Kaggle private RMSE',
          v: fmt(latest.private_rmse, 3),
          sub: `scored on the Big Data Bowl prediction set${isNum(ref?.first_place) ? ` · winner ${fmt(ref?.first_place, 3)}` : ''}${isNum(ref?.teams) ? ` · ${int(ref?.teams)} teams` : ''}`,
        }
      : null,
    isNum(cov80) ? { k: '80% uncertainty regions', v: pct(cov80, 1), sub: 'of real positions fell inside them (target: 80%)' } : null,
    isNum(cf?.share_p_complete_moved_expected_way)
      ? { k: 'Closer → harder catch', v: pct(cf?.share_p_complete_moved_expected_way), sub: `of ${int(cf?.n)} plays: moving the nearest defender closer lowered P(complete)` }
      : null,
  ]
  const shown = items.filter((x): x is NonNullable<typeof x> => !!x)
  if (!shown.length)
    return (
      <>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="glass stat-big">
            <div className="skeleton" style={{ width: '70%' }} />
          </div>
        ))}
      </>
    )
  return (
    <>
      {shown.map((s, i) => (
        <Reveal key={s.k} delay={i * 80} className="glass stat-big">
          <span className="eyebrow">{s.k}</span>
          <b>{s.v}</b>
          <small>{s.sub}</small>
        </Reveal>
      ))}
    </>
  )
}
