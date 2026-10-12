//! The player car: input, physics integration and visuals.

use bevy::prelude::*;

use crate::physics::{self, CarState, Controls, Handling};
use crate::track::TrackLayout;

/// Collision radius of the car body.
pub const CAR_RADIUS: f32 = 20.0;
const CAR_SIZE: Vec2 = Vec2::new(30.0, 52.0);
const WALL_BOUNCE: f32 = 0.35;

#[derive(Component)]
pub struct Car {
    pub state: CarState,
    pub controls: Controls,
}

#[derive(Resource, Default)]
pub struct CarHandling(pub Handling);

pub struct CarPlugin;

impl Plugin for CarPlugin {
    fn build(&self, app: &mut App) {
        app.init_resource::<CarHandling>()
            .add_systems(Startup, spawn_car)
            .add_systems(Update, read_input)
            // Physics runs at a fixed rate so handling is frame-rate independent.
            .add_systems(FixedUpdate, drive)
            .add_systems(
                PostUpdate,
                sync_transform.before(TransformSystems::Propagate),
            );
    }
}

fn spawn_car(mut commands: Commands) {
    let start = CarState {
        position: Vec2::new(-320.0, 790.0),
        // Face left (counter-clockwise lap) along the top straight.
        heading: std::f32::consts::FRAC_PI_2,
        ..default()
    };

    let body = Color::srgb(0.85, 0.12, 0.1);
    let glass = Color::srgb(0.15, 0.2, 0.3);
    let tyre = Color::srgb(0.08, 0.08, 0.08);

    commands
        .spawn((
            Car {
                state: start,
                controls: Controls::default(),
            },
            Transform::from_translation(start.position.extend(10.0)),
            Visibility::default(),
        ))
        .with_children(|car| {
            // Wheels first so the body sits on top.
            for (x, y) in [(-1.0, 1.0), (1.0, 1.0), (-1.0, -1.0), (1.0, -1.0)] {
                car.spawn((
                    Sprite::from_color(tyre, Vec2::new(8.0, 14.0)),
                    Transform::from_xyz(x * CAR_SIZE.x / 2.0, y * CAR_SIZE.y * 0.3, 0.0),
                ));
            }
            car.spawn((
                Sprite::from_color(body, CAR_SIZE),
                Transform::from_xyz(0.0, 0.0, 0.1),
            ));
            // Windscreen marks the front.
            car.spawn((
                Sprite::from_color(glass, Vec2::new(CAR_SIZE.x - 8.0, 10.0)),
                Transform::from_xyz(0.0, CAR_SIZE.y * 0.15, 0.2),
            ));
            // Racing stripe.
            car.spawn((
                Sprite::from_color(Color::WHITE, Vec2::new(5.0, CAR_SIZE.y)),
                Transform::from_xyz(0.0, 0.0, 0.15),
            ));
        });
}

/// Keyboard: arrows or WASD, Space for handbrake. Gamepad: left stick to
/// steer, right trigger / A to accelerate, left trigger / B to brake.
pub fn read_input(
    keys: Res<ButtonInput<KeyCode>>,
    gamepads: Query<&Gamepad>,
    mut cars: Query<&mut Car>,
) {
    let axis = |pos: &[KeyCode], neg: &[KeyCode]| {
        let p = pos.iter().any(|k| keys.pressed(*k)) as i32 as f32;
        let n = neg.iter().any(|k| keys.pressed(*k)) as i32 as f32;
        p - n
    };
    let mut controls = Controls {
        throttle: axis(
            &[KeyCode::ArrowUp, KeyCode::KeyW],
            &[KeyCode::ArrowDown, KeyCode::KeyS],
        ),
        steer: axis(
            &[KeyCode::ArrowLeft, KeyCode::KeyA],
            &[KeyCode::ArrowRight, KeyCode::KeyD],
        ),
        handbrake: keys.pressed(KeyCode::Space),
    };

    for pad in &gamepads {
        let stick = pad.left_stick();
        if stick.x.abs() > 0.15 {
            controls.steer = -stick.x;
        }
        let gas = pad.get(GamepadButton::RightTrigger2).unwrap_or(0.0)
            + pad.pressed(GamepadButton::South) as i32 as f32;
        let brake = pad.get(GamepadButton::LeftTrigger2).unwrap_or(0.0)
            + pad.pressed(GamepadButton::East) as i32 as f32;
        if gas > 0.05 || brake > 0.05 {
            controls.throttle = (gas - brake).clamp(-1.0, 1.0);
        }
        controls.handbrake |= pad.pressed(GamepadButton::RightTrigger);
    }

    for mut car in &mut cars {
        car.controls = controls;
    }
}

fn drive(
    time: Res<Time>,
    handling: Res<CarHandling>,
    track: Res<TrackLayout>,
    mut cars: Query<&mut Car>,
) {
    let dt = time.delta_secs();
    for mut car in &mut cars {
        let drag = track.surface_drag(car.state.position);
        let mut state = physics::step(car.state, car.controls, &handling.0, drag, dt);
        for wall in &track.walls {
            physics::collide_with_wall(&mut state, CAR_RADIUS, wall, WALL_BOUNCE);
        }
        car.state = state;
    }
}

fn sync_transform(mut cars: Query<(&Car, &mut Transform)>) {
    for (car, mut transform) in &mut cars {
        transform.translation = car.state.position.extend(transform.translation.z);
        transform.rotation = Quat::from_rotation_z(car.state.heading);
    }
}
