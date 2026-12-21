## Inspiration

If you've ever watched football with someone who really cares about it, you've heard them yell that the safety should have been there. I always wondered if you could actually check that. The NFL tracks where every player is ten times a second, so we know exactly where the safety was. What the data can't tell you is where a normal player would have ended up in his place, or how the play changes if he starts two yards deeper. I wanted to build something that could answer that, and I wanted it to be fun to look at too.

![The Ghost Snap landing page replaying a real interception, with the defender circled next to his ghost](https://raw.githubusercontent.com/luvudeshi/ghost-snap/main/docs/images/landing.jpg)

## What it does

Ghost Snap takes real NFL pass plays and puts them in a 3D stadium in your browser. When the ball is thrown, the key defenders each get a ghost, which is a glowing version of them that moves the way an average player would have from that same spot. You can watch the real guy race his ghost to the ball. The glowing patches on the field show everywhere the model thinks he could have ended up.

![A deep pass in the 3D theater with glowing patches around each defender](https://raw.githubusercontent.com/luvudeshi/ghost-snap/main/docs/images/theater.jpg)

The part I like most is the What-If Lab. You pause the play right at the throw and drag a defender somewhere else, and about a second later the whole thing plays out again with new odds. On the play below, moving a linebacker just two yards takes the chance of a catch from 64% down to 12%. That's the most dramatic one on the site, but it shows how much a couple of steps can matter.

![Moving a linebacker two yards in the What-If Lab and watching the play run again](https://raw.githubusercontent.com/luvudeshi/ghost-snap/main/docs/images/what-if.gif)

There's also a leaderboard of which defenders beat their ghosts by the most, along with a page that shows how well the model holds up when you test it.

![The leaderboard of defenders who finish closer to the ball than their ghosts](https://raw.githubusercontent.com/luvudeshi/ghost-snap/main/docs/images/leaderboard.jpg)

## How I built it

The data comes from the NFL's Big Data Bowl and covers about 14,000 passes from the 2023 season. I trained the model on the first 14 weeks and saved the last two for testing, so every play on the site is one the model never trained on.

The model looks at all the tracked players together and learns how they react to each other once the ball is in the air. It doesn't just guess one path for each player. It comes up with a bunch of different ways the play could go, and a second model looks at how each one ends to work out the chance of a catch.

For the leaderboard, I measure how far the ghost ends up from the ball and subtract how far the real player ends up from it.

$$
\text{COG} = d_{\text{ghost}} - d_{\text{real}}
$$

A positive number means he got closer than an average player would have. The problem is that someone with only a few plays can look amazing by luck, so I pull everyone toward the league average based on how many plays they have.

$$
\text{score} = \mu + \frac{n}{n + 65}\left(\overline{\text{COG}} - \mu\right)
$$

Here \\(\mu\\) is the league average and \\(n\\) is the number of plays he has. The 65 comes from how noisy the data is, and it means you need a lot of good plays before your score really moves.

The site itself is built with React and Three.js. The models run right on your own computer, so there's no server doing the work behind the scenes.

## How well it works

On the two weeks I held back, the model's typical error was about 0.6 yards, while the best simple method I compared it to was off by about 1.6. I also ran a bigger version of it through the official Kaggle competition as a late entry and got 0.548. The top 50 cutoff was around 0.528, so it's close but it wouldn't have made it in.

The test I cared about most was whether the what-ifs make sense. When I moved the nearest defender two yards closer to the ball, the chance of a catch went down on 77% of plays, and the average drop was about 10 points.

![The evidence page showing how the model did on games it had never seen](https://raw.githubusercontent.com/luvudeshi/ghost-snap/main/docs/images/evidence.jpg)

## Challenges I ran into

The first ghosts looked terrible. They shook around so much that some of them were technically moving almost three times as fast as a real NFL player. It took a while to figure out how to smooth their paths without losing the realistic movement.

Getting everything to run in a browser was its own headache. I had to rewrite a lot of the Python code in TypeScript and then keep checking that both versions gave the same answers. The 3D scene was also pretty slow at first, so I rebuilt parts of it until it ran more than twice as fast.

The hardest thing to accept was a result I didn't want. I was hoping that defenders who beat their ghosts early in the season would give up fewer catches later on, and that turned out not to be true at all. I left that on the site anyway, because I'd rather people know what the number can't tell them.

## What I learned

I went in thinking that if the model was accurate, the what-ifs would just work. They don't come for free like that. A model can be great at predicting real plays and still do something weird when you change one, so you have to test that part separately.

I also learned how much it helps to actually see this stuff. I could have put all of these numbers in a table and most people would have skipped right past it. Watching a player chase his own ghost makes the same idea click in a few seconds.

## What's next

I'd love to let people move players around before the snap, but that needs tracking data for the full play. I also want to make ghosts for specific teams, since an average player in one defense might be doing a completely different job than in another.

*The tracking data is from the NFL Big Data Bowl 2026 (CC BY-NC 4.0) and is used non-commercially. Expected points come from nflverse (CC BY 4.0), and the player animations are by Quaternius (CC0). This project isn't affiliated with the NFL.*
