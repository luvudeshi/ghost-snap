/** Placeholder for the Ghost Leaderboard (Closing Over Ghost). */
export default function GhostsPage() {
  return (
    <div className="content">
      <div className="content-inner">
        <span className="eyebrow">Ghost Leaderboard</span>
        <h1>
          Who beats their <em>ghost</em>?
        </h1>
        <p className="lede">
          Closing Over Ghost (COG) measures how much closer each defender gets to the catch point than the model’s league-average ghost from the same situation at the throw, with shrinkage and confidence intervals.
        </p>
        <div className="glass card" style={{ marginTop: 28 }}>
          <table className="board">
            <thead>
              <tr>
                <th>#</th>
                <th>Defender</th>
                <th>Team</th>
                <th>Targets</th>
                <th>COG (yd)</th>
                <th>80% interval</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 8 }, (_, i) => (
                <tr key={i}>
                  <td>{i + 1}</td>
                  {Array.from({ length: 5 }, (_, j) => (
                    <td key={j}>
                      <div className="skeleton" style={{ width: `${50 + ((i * 7 + j * 13) % 45)}%` }} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="placeholder-note">Placeholder: the leaderboard fills in when the model’s held-out evaluation is done.</div>
      </div>
    </div>
  )
}
