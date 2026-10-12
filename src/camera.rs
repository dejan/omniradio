//! A camera that follows the car and looks slightly ahead of it at speed.

use bevy::prelude::*;

use crate::car::Car;

/// How quickly the camera catches up with its target.
const FOLLOW_DECAY: f32 = 6.0;
/// Seconds of travel the camera looks ahead.
const LOOK_AHEAD: f32 = 0.35;
/// Orthographic scale; above 1.0 shows more of the track.
const ZOOM: f32 = 1.3;

pub struct CameraPlugin;

impl Plugin for CameraPlugin {
    fn build(&self, app: &mut App) {
        app.add_systems(Startup, spawn_camera)
            .add_systems(PostUpdate, follow_car.before(TransformSystems::Propagate));
    }
}

fn spawn_camera(mut commands: Commands) {
    commands.spawn((
        Camera2d,
        // Zoom out a little so there is time to react at speed.
        Projection::Orthographic(OrthographicProjection {
            scale: ZOOM,
            ..OrthographicProjection::default_2d()
        }),
        Transform::from_xyz(-320.0, 790.0, 100.0),
    ));
}

fn follow_car(
    time: Res<Time>,
    car: Single<&Car>,
    mut camera: Single<&mut Transform, With<Camera2d>>,
) {
    let target = car.state.position + car.state.velocity * LOOK_AHEAD;
    let target = target.extend(camera.translation.z);
    camera
        .translation
        .smooth_nudge(&target, FOLLOW_DECAY, time.delta_secs());
}
