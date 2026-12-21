import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useLayoutEffect, useRef } from 'react'
import { Link } from 'react-router-dom'

gsap.registerPlugin(ScrollTrigger)
// Reveals follow wall-clock time, so they finish even if frames are dropped.
gsap.ticker.lagSmoothing(0)

const BEATS = [
  { k: '01', big: <>Every pass play hides a <em>second play</em>: the one a league-average defense would have run.</>, sub: 'Ghost Snap learns how defenders move while the ball is in the air from every 2023 pass play.' },
  { k: '02', big: <>We draw that play as <em>ghosts</em> beside the real defenders.</>, sub: 'Holograms show where a typical defender would have gone. The gap between ghost and reality is the story.' },
  { k: '03', big: <>Then a coach moves one defender, and <em>the play re-runs</em>.</>, sub: 'Drag a safety two yards deeper at the throw and see the catch point, completion chance and expected points change.' },
]

/** Placeholder for the cinematic scroll story (camera flights come later). */
export default function StoryPage() {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const ctx = gsap.context(() => {
      gsap.utils.toArray<HTMLElement>('.story-section').forEach((el, i) => {
        // The hero animates on load; later beats reveal as they scroll into view.
        gsap.from(el.querySelectorAll('.reveal'), {
          opacity: 0,
          y: 40,
          stagger: 0.12,
          duration: 0.9,
          ease: 'power3.out',
          ...(i === 0 ? { delay: 0.2 } : { scrollTrigger: { trigger: el, scroller: root.current, start: 'top 80%', once: true } }),
        })
      })
    }, root)
    return () => ctx.revert()
  }, [])
  return (
    <div className="content" ref={root}>
      <div className="content-inner">
        <section className="story-section" style={{ minHeight: '80vh' }}>
          <span className="eyebrow reveal">AQX Data Bowl 5.0 · NFL Big Data Bowl 2026 tracking</span>
          <h1 className="reveal">
            What if the defense <em>had</em> been there?
          </h1>
          <p className="lede reveal">Ghost Snap is a generative what-if engine for NFL pass plays. Replay real plays in a night stadium, compare every defender to the model’s “ghost”, then move a defender and watch the play re-simulate.</p>
          <div className="reveal" style={{ display: 'flex', gap: 10, marginTop: 24 }}>
            <Link className="btn primary" to="/theater">
              Enter the Play Theater
            </Link>
            <Link className="btn" to="/what-if">
              Try the What-If Lab
            </Link>
          </div>
        </section>
        {BEATS.map((b) => (
          <section key={b.k} className="story-section">
            <span className="eyebrow reveal">{b.k}</span>
            <div className="big reveal">{b.big}</div>
            <p className="lede reveal">{b.sub}</p>
          </section>
        ))}
        <div className="placeholder-note">Draft: the full scroll story with 3D camera flights and the headline finding comes once the model results are in.</div>
      </div>
    </div>
  )
}
