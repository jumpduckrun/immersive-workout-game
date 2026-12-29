# Immersive Workout Game

![Jump Duck Run: immersive workout games](img/banner.jpg)

A free **interactive workout** that runs in your browser. Obstacles come at you in first person and you clear them with your body: jump, duck, step aside, punch and sprint. No equipment, no controller, no sign-up.

**[▶ Play it now](https://jumpduckrun.github.io/immersive-workout-game/)**

| Lava Road | Ice Canyon |
|---|---|
| ![Immersive workout game: jump over a hurdle on a lava track](img/screenshot-lava.jpg) | ![Reaction training: duck under a beam on an ice track](img/screenshot-ice.jpg) |

## How to play

1. Clear about two metres of floor and open the game on a laptop or TV.
2. Pick 1, 3, 5 or 10 minutes and a pace.
3. Run in place and do what the screen calls.

| Call | What you do |
|---|---|
| **JUMP** | Hop over the low hurdle |
| **DUCK** | Squat under the beam |
| **STEP LEFT / RIGHT** | One big step the way the arrow points |
| **PUNCH** | Break the block. Medium and Hard bring punch series |
| **SPRINT** | High knees for the last 8 seconds of every level |

Every run starts with a warm-up and ends with a cool-down. Runs of 5 and 10 minutes add water breaks.

| Moves per run (seed 1) | Easy | Medium | Hard |
|---|---|---|---|
| 1 minute | 9 | 12 | 18 |
| 3 minutes | 35 | 46 | 71 |
| 5 minutes | 62 | 85 | 126 |
| 10 minutes | 133 | 179 | 264 |

## Camera score (beta)

Tick **Camera score** before you start and the game checks whether you really jumped, ducked, stepped or punched. Stand where the camera sees your head, shoulders and arms.

Detection uses [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) in your browser. The video is never recorded or uploaded. The library and model load from jsDelivr and Google the first time you turn it on. The camera needs `https` or `localhost`.

## Share the same run

A seed always builds the same obstacles, so friends or a class can race through an identical run:

```
https://jumpduckrun.github.io/immersive-workout-game/?minutes=5&pace=hard&seed=42
```

| Option | Values |
|---|---|
| `minutes` | `1`, `3`, `5`, `10` |
| `pace` | `easy`, `medium`, `hard` |
| `seed` | any whole number |
| `sound`, `voice` | `off` |
| `autostart` | `1` skips the menu (browsers may keep the sound off until you click) |

## Run your own copy

There is nothing to install or build. Download the repository and open `index.html`, or put the folder on any web host.

- [`js/plan.js`](js/plan.js) builds the workout: levels, breaks and moves
- [`js/pose.js`](js/pose.js) decides from body positions whether a move was made
- [`js/camera.js`](js/camera.js) opens the camera and loads the pose model, only in camera mode
- [`js/game.js`](js/game.js) draws the track on a canvas and makes the music and voice calls
- `npm test` checks the plans and the move detector (needs Node 20 or newer)

Want another level name, move or world? Issues and pull requests are welcome.

## Filmed missions on YouTube

The game comes from [Jump Duck Run, a YouTube channel of immersive workout games](https://www.youtube.com/@jumpduckrun). The videos use the same moves in full worlds:

- [Midnight Express](https://www.youtube.com/watch?v=RS16NU9ysAw): 12-minute boxing cardio on a runaway train
- [Ocean Run](https://www.youtube.com/watch?v=kOPUMkLAqdY): 10-minute immersive interactive warm-up under the sea
- [Dino Run](https://www.youtube.com/watch?v=q0-uYri0kIo): 10-minute POV run from jungle to volcano
- [Christmas Run](https://www.youtube.com/watch?v=x5qBOlWhegc): 11-minute holiday home cardio

## Safety

Go at your own pace and swap jumps for a march if you need to. Stop if you feel pain or dizziness, and ask a doctor first if you have a health condition.

## License

Code: [MIT](LICENSE). The Jump Duck Run name, logo and artwork are not covered by it.
