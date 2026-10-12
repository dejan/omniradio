//! Developer tooling for automated checks.
//!
//! `SUPER_CARS_SCREENSHOT=out.png cargo run` drives the car on autopilot for
//! a couple of seconds, saves a screenshot and exits. Handy for verifying
//! visuals without a human at the keyboard.

use bevy::prelude::*;
use bevy::render::view::screenshot::{Screenshot, save_to_disk};

use crate::car::{Car, read_input};

const AUTOPILOT_SECONDS: f32 = 2.5;

#[derive(Resource)]
struct ScreenshotPath(String);

pub struct DevPlugin;

impl Plugin for DevPlugin {
    fn build(&self, app: &mut App) {
        let Ok(path) = std::env::var("SUPER_CARS_SCREENSHOT") else {
            return;
        };
        app.insert_resource(ScreenshotPath(path))
            .add_systems(Update, autopilot.after(read_input));
    }
}

fn autopilot(
    mut commands: Commands,
    time: Res<Time>,
    path: Res<ScreenshotPath>,
    mut cars: Query<&mut Car>,
    mut taken: Local<Option<f32>>,
    mut exit: MessageWriter<AppExit>,
) {
    let t = time.elapsed_secs();
    for mut car in &mut cars {
        car.controls.throttle = 1.0;
        car.controls.steer = if t > 1.2 { 0.6 } else { 0.0 };
    }
    match *taken {
        None if t >= AUTOPILOT_SECONDS => {
            commands
                .spawn(Screenshot::primary_window())
                .observe(save_to_disk(path.0.clone()));
            *taken = Some(t);
        }
        Some(at) if t - at > 1.0 => {
            exit.write(AppExit::Success);
        }
        _ => {}
    }
}
