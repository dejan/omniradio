//! Pure, engine-independent car physics. Everything here is plain math so it
//! can be unit-tested without spinning up Bevy.

use bevy::math::{Rot2, Vec2};

/// Tunable handling parameters. Units are world pixels and seconds.
#[derive(Clone, Copy, Debug)]
pub struct Handling {
    /// Forward acceleration when throttle is fully pressed.
    pub engine_accel: f32,
    /// Deceleration when braking while moving forward.
    pub brake_decel: f32,
    /// Acceleration when reversing from (near) standstill.
    pub reverse_accel: f32,
    pub max_forward_speed: f32,
    pub max_reverse_speed: f32,
    /// Linear drag applied to forward speed (per second).
    pub rolling_drag: f32,
    /// How quickly sideways velocity is killed (per second). Lower = more drift.
    pub grip: f32,
    /// Grip while the handbrake is held.
    pub handbrake_grip: f32,
    /// Maximum turn rate in radians per second at full steering.
    pub turn_rate: f32,
    /// Speed at which steering reaches full authority.
    pub full_steer_speed: f32,
}

impl Default for Handling {
    fn default() -> Self {
        Self {
            engine_accel: 520.0,
            brake_decel: 900.0,
            reverse_accel: 300.0,
            max_forward_speed: 620.0,
            max_reverse_speed: 200.0,
            rolling_drag: 0.6,
            grip: 8.0,
            handbrake_grip: 1.2,
            turn_rate: 3.4,
            full_steer_speed: 160.0,
        }
    }
}

/// Player intent for one frame. Axes are in `-1.0..=1.0`.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Controls {
    /// +1 accelerate, -1 brake / reverse.
    pub throttle: f32,
    /// +1 turn left (counter-clockwise), -1 turn right.
    pub steer: f32,
    pub handbrake: bool,
}

/// Kinematic state of a car.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct CarState {
    pub position: Vec2,
    /// Heading angle in radians; 0 means the car faces +Y (up the screen).
    pub heading: f32,
    pub velocity: Vec2,
}

impl CarState {
    /// Unit vector the car's nose points along.
    pub fn forward(&self) -> Vec2 {
        Rot2::radians(self.heading) * Vec2::Y
    }

    /// Signed speed along the car's nose (negative when reversing).
    pub fn forward_speed(&self) -> f32 {
        self.velocity.dot(self.forward())
    }
}

/// Advances the car by `dt` seconds. `surface_drag` is extra drag from the
/// ground the car is on (0 on asphalt, higher on grass).
pub fn step(
    mut car: CarState,
    controls: Controls,
    handling: &Handling,
    surface_drag: f32,
    dt: f32,
) -> CarState {
    let throttle = controls.throttle.clamp(-1.0, 1.0);
    let steer = controls.steer.clamp(-1.0, 1.0);

    let forward = car.forward();
    let right = Vec2::new(forward.y, -forward.x);
    let mut fwd_speed = car.forward_speed();
    let mut side_speed = car.velocity.dot(right);

    // Engine, brakes and reverse.
    if throttle > 0.0 {
        fwd_speed += handling.engine_accel * throttle * dt;
    } else if throttle < 0.0 {
        if fwd_speed > 1.0 {
            fwd_speed = (fwd_speed + handling.brake_decel * throttle * dt).max(0.0);
        } else {
            fwd_speed += handling.reverse_accel * throttle * dt;
        }
    }

    // Drag: rolling resistance plus whatever the surface adds.
    fwd_speed *= (-(handling.rolling_drag + surface_drag) * dt).exp();
    fwd_speed = fwd_speed.clamp(-handling.max_reverse_speed, handling.max_forward_speed);

    // Tyres bleed off sideways motion; less grip means longer slides.
    let grip = if controls.handbrake {
        handling.handbrake_grip
    } else {
        handling.grip
    };
    side_speed *= (-grip * dt).exp();
    if controls.handbrake {
        fwd_speed *= (-1.5 * dt).exp();
    }

    // Steering authority ramps up with speed and flips when reversing, like
    // a real car (and like the original game).
    let authority = (fwd_speed.abs() / handling.full_steer_speed).min(1.0);
    let direction = fwd_speed.signum();
    car.heading += steer * handling.turn_rate * authority * direction * dt;

    car.velocity = forward * fwd_speed + right * side_speed;
    car.position += car.velocity * dt;
    car
}

/// Axis-aligned rectangle used for walls.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Aabb {
    pub min: Vec2,
    pub max: Vec2,
}

impl Aabb {
    pub fn from_center_size(center: Vec2, size: Vec2) -> Self {
        Self {
            min: center - size / 2.0,
            max: center + size / 2.0,
        }
    }

    pub fn contains(&self, p: Vec2) -> bool {
        p.cmpge(self.min).all() && p.cmple(self.max).all()
    }
}

/// Pushes a circular car out of a wall and bounces its velocity.
/// Returns `true` if a collision happened.
pub fn collide_with_wall(car: &mut CarState, radius: f32, wall: &Aabb, bounce: f32) -> bool {
    let closest = car.position.clamp(wall.min, wall.max);
    let delta = car.position - closest;
    let dist_sq = delta.length_squared();
    if dist_sq >= radius * radius {
        return false;
    }

    let normal = if dist_sq > f32::EPSILON {
        delta / dist_sq.sqrt()
    } else {
        // Centre is inside the box: push out along the shallowest axis.
        let to_min = car.position - wall.min;
        let to_max = wall.max - car.position;
        let candidates = [
            (to_min.x, Vec2::NEG_X),
            (to_max.x, Vec2::X),
            (to_min.y, Vec2::NEG_Y),
            (to_max.y, Vec2::Y),
        ];
        candidates
            .into_iter()
            .min_by(|a, b| a.0.total_cmp(&b.0))
            .map(|(_, n)| n)
            .unwrap()
    };

    car.position = closest + normal * radius;
    let into_wall = car.velocity.dot(normal);
    if into_wall < 0.0 {
        car.velocity -= normal * into_wall * (1.0 + bounce);
        // Scraping along a wall costs some speed.
        car.velocity *= 0.85;
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    const DT: f32 = 1.0 / 60.0;

    fn run(mut car: CarState, controls: Controls, seconds: f32) -> CarState {
        let handling = Handling::default();
        for _ in 0..(seconds / DT) as usize {
            car = step(car, controls, &handling, 0.0, DT);
        }
        car
    }

    #[test]
    fn throttle_moves_car_forward_up_to_top_speed() {
        let car = run(
            CarState::default(),
            Controls {
                throttle: 1.0,
                ..default()
            },
            10.0,
        );
        assert!(car.position.y > 1000.0);
        assert!(car.position.x.abs() < 1e-3);
        assert!(car.forward_speed() <= Handling::default().max_forward_speed + 1e-3);
    }

    #[test]
    fn coasting_slows_the_car_down() {
        let moving = run(
            CarState::default(),
            Controls {
                throttle: 1.0,
                ..default()
            },
            2.0,
        );
        let coasted = run(moving, Controls::default(), 3.0);
        assert!(coasted.forward_speed() < moving.forward_speed() * 0.3);
    }

    #[test]
    fn brake_then_reverse() {
        let moving = run(
            CarState::default(),
            Controls {
                throttle: 1.0,
                ..default()
            },
            1.0,
        );
        let stopped = run(
            moving,
            Controls {
                throttle: -1.0,
                ..default()
            },
            1.0,
        );
        let reversing = run(
            stopped,
            Controls {
                throttle: -1.0,
                ..default()
            },
            2.0,
        );
        assert!(reversing.forward_speed() < -50.0);
    }

    #[test]
    fn cannot_steer_while_stationary() {
        let car = run(
            CarState::default(),
            Controls {
                steer: 1.0,
                ..default()
            },
            1.0,
        );
        assert_eq!(car.heading, 0.0);
    }

    #[test]
    fn steering_left_turns_counter_clockwise() {
        let car = run(
            CarState::default(),
            Controls {
                throttle: 1.0,
                steer: 1.0,
                ..default()
            },
            0.5,
        );
        assert!(car.heading > 0.0);
        assert!(car.position.x < 0.0, "turning left should drift to -X");
    }

    #[test]
    fn handbrake_slides_more_than_normal_grip() {
        let moving = run(
            CarState::default(),
            Controls {
                throttle: 1.0,
                ..default()
            },
            2.0,
        );
        let turn = Controls {
            throttle: 1.0,
            steer: 1.0,
            handbrake: false,
        };
        let grippy = run(moving, turn, 0.4);
        let slidey = run(
            moving,
            Controls {
                handbrake: true,
                ..turn
            },
            0.4,
        );
        let side = |c: &CarState| c.velocity.perp_dot(c.forward()).abs();
        assert!(side(&slidey) > side(&grippy));
    }

    #[test]
    fn wall_pushes_car_out_and_bounces() {
        let wall = Aabb::from_center_size(Vec2::new(0.0, 100.0), Vec2::new(200.0, 20.0));
        let mut car = CarState {
            position: Vec2::new(0.0, 80.0),
            velocity: Vec2::new(0.0, 300.0),
            ..default()
        };
        assert!(collide_with_wall(&mut car, 15.0, &wall, 0.3));
        assert!(car.position.y <= 75.0 + 1e-3);
        assert!(car.velocity.y < 0.0);
    }

    #[test]
    fn far_away_car_does_not_collide() {
        let wall = Aabb::from_center_size(Vec2::ZERO, Vec2::splat(10.0));
        let mut car = CarState {
            position: Vec2::new(100.0, 0.0),
            ..default()
        };
        assert!(!collide_with_wall(&mut car, 15.0, &wall, 0.3));
    }

    fn default<T: Default>() -> T {
        T::default()
    }
}
