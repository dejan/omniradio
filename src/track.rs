//! The test polygon: an asphalt yard with a walled infield to drive around,
//! some grass that slows you down, and a few obstacles.

use bevy::prelude::*;

use crate::physics::Aabb;

pub const ARENA_SIZE: Vec2 = Vec2::new(3200.0, 2200.0);
const WALL_THICKNESS: f32 = 40.0;

const ASPHALT: Color = Color::srgb(0.33, 0.34, 0.36);
const GRASS: Color = Color::srgb(0.24, 0.52, 0.22);
const WALL: Color = Color::srgb(0.85, 0.82, 0.75);
const KERB_RED: Color = Color::srgb(0.8, 0.15, 0.12);
const LANE_MARK: Color = Color::srgb(0.9, 0.9, 0.85);

/// Extra drag applied by grass, per second.
pub const GRASS_DRAG: f32 = 2.2;

#[derive(Resource, Default)]
pub struct TrackLayout {
    pub walls: Vec<Aabb>,
    pub grass: Vec<Aabb>,
}

impl TrackLayout {
    /// Builds the hard-coded test polygon.
    pub fn test_polygon() -> Self {
        let half = ARENA_SIZE / 2.0;
        let t = WALL_THICKNESS;
        let mut walls = vec![
            // Outer boundary.
            Aabb::from_center_size(
                Vec2::new(0.0, half.y + t / 2.0),
                Vec2::new(ARENA_SIZE.x + 2.0 * t, t),
            ),
            Aabb::from_center_size(
                Vec2::new(0.0, -half.y - t / 2.0),
                Vec2::new(ARENA_SIZE.x + 2.0 * t, t),
            ),
            Aabb::from_center_size(Vec2::new(half.x + t / 2.0, 0.0), Vec2::new(t, ARENA_SIZE.y)),
            Aabb::from_center_size(
                Vec2::new(-half.x - t / 2.0, 0.0),
                Vec2::new(t, ARENA_SIZE.y),
            ),
        ];

        // Infield: a grass island ringed by a low barrier, so there is a loop
        // to lap.
        let infield = Vec2::new(1700.0, 800.0);
        let b = 30.0;
        let ih = infield / 2.0;
        walls.extend([
            Aabb::from_center_size(Vec2::new(0.0, ih.y - b / 2.0), Vec2::new(infield.x, b)),
            Aabb::from_center_size(Vec2::new(0.0, -ih.y + b / 2.0), Vec2::new(infield.x, b)),
            Aabb::from_center_size(Vec2::new(ih.x - b / 2.0, 0.0), Vec2::new(b, infield.y)),
            Aabb::from_center_size(Vec2::new(-ih.x + b / 2.0, 0.0), Vec2::new(b, infield.y)),
        ]);

        // A chicane of blocks on the right-hand straight.
        walls.push(Aabb::from_center_size(
            Vec2::new(1250.0, 250.0),
            Vec2::new(260.0, 40.0),
        ));
        walls.push(Aabb::from_center_size(
            Vec2::new(1450.0, -250.0),
            Vec2::new(260.0, 40.0),
        ));

        let grass = vec![
            // Grass verges around the infield.
            Aabb::from_center_size(Vec2::ZERO, infield + Vec2::splat(160.0)),
            // A grass patch in the bottom-left corner to cut through (slowly).
            Aabb::from_center_size(Vec2::new(-1350.0, -850.0), Vec2::new(500.0, 500.0)),
        ];

        Self { walls, grass }
    }

    pub fn surface_drag(&self, p: Vec2) -> f32 {
        if self.grass.iter().any(|g| g.contains(p)) {
            GRASS_DRAG
        } else {
            0.0
        }
    }
}

pub struct TrackPlugin;

impl Plugin for TrackPlugin {
    fn build(&self, app: &mut App) {
        app.insert_resource(TrackLayout::test_polygon())
            .add_systems(Startup, spawn_track);
    }
}

fn rect(center: Vec2, size: Vec2, color: Color, z: f32) -> (Sprite, Transform) {
    (
        Sprite::from_color(color, size),
        Transform::from_translation(center.extend(z)),
    )
}

fn spawn_track(mut commands: Commands, layout: Res<TrackLayout>) {
    // Ground.
    commands.spawn(rect(Vec2::ZERO, ARENA_SIZE, ASPHALT, 0.0));
    for g in &layout.grass {
        commands.spawn(rect((g.min + g.max) / 2.0, g.max - g.min, GRASS, 0.1));
    }

    // Dashed centre line around the infield loop, as a visual guide.
    let half = ARENA_SIZE / 2.0;
    let mid_y = (400.0 + half.y) / 2.0 + 40.0;
    let mid_x = (850.0 + half.x) / 2.0 + 40.0;
    let mut x = -mid_x;
    while x < mid_x {
        commands.spawn(rect(
            Vec2::new(x, mid_y),
            Vec2::new(60.0, 8.0),
            LANE_MARK,
            0.2,
        ));
        commands.spawn(rect(
            Vec2::new(x, -mid_y),
            Vec2::new(60.0, 8.0),
            LANE_MARK,
            0.2,
        ));
        x += 120.0;
    }

    // Start/finish line across the top straight, from the infield verge to
    // the outer wall.
    let road_bottom = 480.0;
    let squares = ((half.y - road_bottom) / 20.0) as i32;
    for i in 0..squares {
        for j in 0..2 {
            let color = if (i + j) % 2 == 0 {
                Color::WHITE
            } else {
                Color::BLACK
            };
            commands.spawn(rect(
                Vec2::new(
                    -200.0 + j as f32 * 20.0,
                    road_bottom + 20.0 * i as f32 + 10.0,
                ),
                Vec2::splat(20.0),
                color,
                0.3,
            ));
        }
    }

    // Walls, with red kerb edging so they read clearly from above.
    for w in &layout.walls {
        let center = (w.min + w.max) / 2.0;
        let size = w.max - w.min;
        commands.spawn(rect(center, size + Vec2::splat(12.0), KERB_RED, 0.4));
        commands.spawn(rect(center, size, WALL, 0.5));
    }
}
