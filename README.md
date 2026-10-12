# Super Cars

A top-down arcade racer in Rust, inspired by the Amiga classic *Super Cars*.
Built with [Bevy](https://bevyengine.org/).

## Run

```sh
cargo run
```

The first build compiles Bevy and takes a few minutes; later builds are quick.

## Controls

| Action      | Keyboard        | Gamepad                    |
|-------------|-----------------|----------------------------|
| Accelerate  | Up / W          | Right trigger or A         |
| Brake / reverse | Down / S    | Left trigger or B          |
| Steer       | Left/Right, A/D | Left stick                 |
| Handbrake   | Space           | Right bumper               |

## Layout

- `src/physics.rs` – engine-independent car handling and wall collisions (unit tested)
- `src/car.rs` – player input, fixed-timestep driving, car visuals
- `src/track.rs` – the test polygon: walls, grass, markings
- `src/camera.rs` – follow camera with look-ahead
- `src/hud.rs` – speed readout and hints

Handling is tuned in `Handling::default()` in `src/physics.rs`.
