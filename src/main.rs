//! Super Cars: a top-down arcade racer inspired by the Amiga classic.

mod camera;
mod car;
mod dev;
mod hud;
mod physics;
mod track;

use bevy::prelude::*;

fn main() {
    App::new()
        .insert_resource(ClearColor(Color::srgb(0.1, 0.1, 0.12)))
        .add_plugins(DefaultPlugins.set(WindowPlugin {
            primary_window: Some(Window {
                title: "Super Cars".into(),
                resolution: (1280, 800).into(),
                ..default()
            }),
            ..default()
        }))
        .add_plugins((
            track::TrackPlugin,
            car::CarPlugin,
            camera::CameraPlugin,
            hud::HudPlugin,
            dev::DevPlugin,
        ))
        .run();
}
