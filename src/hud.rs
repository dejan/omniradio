//! On-screen speed readout and control hints.

use bevy::prelude::*;

use crate::car::Car;

pub struct HudPlugin;

impl Plugin for HudPlugin {
    fn build(&self, app: &mut App) {
        app.add_systems(Startup, spawn_hud)
            .add_systems(Update, update_speed);
    }
}

#[derive(Component)]
struct SpeedText;

fn spawn_hud(mut commands: Commands) {
    commands.spawn((
        Text::new("Arrows / WASD to drive, Space for handbrake"),
        TextFont {
            font_size: FontSize::Px(16.0),
            ..default()
        },
        Node {
            position_type: PositionType::Absolute,
            bottom: px(12),
            left: px(12),
            ..default()
        },
    ));
    commands.spawn((
        SpeedText,
        Text::new("0 km/h"),
        TextFont {
            font_size: FontSize::Px(28.0),
            ..default()
        },
        Node {
            position_type: PositionType::Absolute,
            top: px(12),
            right: px(16),
            ..default()
        },
    ));
}

fn update_speed(car: Single<&Car>, mut text: Single<&mut Text, With<SpeedText>>) {
    // Treat 1 px as ~4 cm, which makes top speed land around 90 km/h... times
    // a generous arcade fudge factor so it feels fast.
    let kmh = car.state.velocity.length() * 0.4;
    text.0 = format!("{kmh:.0} km/h");
}
