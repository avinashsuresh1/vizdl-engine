use crate::color::ColorValue;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum LightType {
    Directional,
    Point,
    Spot,
    Ambient,
    Hemisphere,
}

impl Default for LightType {
    fn default() -> Self {
        LightType::Directional
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct LightConfig {
    pub name: Option<String>,
    pub description: Option<String>,
    #[serde(rename = "type")]
    pub light_type: Option<LightType>,
    pub color: Option<ColorValue>,
    pub intensity: Option<f64>,
    pub position: Option<[f64; 3]>,
    pub target: Option<[f64; 3]>,
    pub distance: Option<f64>,
    pub decay: Option<f64>,
    pub angle: Option<f64>, // Beam cone angle in degrees
    pub penumbra: Option<f64>,
    pub ground_color: Option<ColorValue>,
    pub cast_shadow: Option<bool>,
    pub lights: Option<Vec<LightConfig>>, // For multi-light rigs
}

impl LightConfig {
    pub fn from_toml(toml_str: &str) -> Result<Self, toml::de::Error> {
        toml::from_str(toml_str)
    }

    pub fn from_yaml(yaml_str: &str) -> Result<Self, serde_yaml::Error> {
        serde_yaml::from_str(yaml_str)
    }

    pub fn get_effective_color(&self) -> [f32; 3] {
        if let Some(ref c) = self.color {
            c.to_rgb()
        } else {
            [1.0, 1.0, 1.0] // Default pure white light
        }
    }

    pub fn get_ground_color(&self) -> [f32; 3] {
        if let Some(ref c) = self.ground_color {
            c.to_rgb()
        } else {
            [0.12, 0.16, 0.23] // Default dark ground bounce #1e293b
        }
    }

    pub fn get_intensity(&self) -> f64 {
        self.intensity.unwrap_or(1.0).max(0.0)
    }

    pub fn get_position(&self) -> [f64; 3] {
        self.position.unwrap_or([20.0, 40.0, 30.0])
    }

    pub fn get_target(&self) -> [f64; 3] {
        self.target.unwrap_or([0.0, 0.0, 0.0])
    }

    pub fn get_angle_radians(&self) -> f64 {
        let deg = self.angle.unwrap_or(45.0);
        deg.to_radians()
    }

    pub fn get_builtin_light(name: &str) -> Option<LightConfig> {
        match name {
            "sunlight" | "sun" => Some(LightConfig {
                name: Some("SunLight".to_string()),
                description: Some("Warm distant sunlight emitter".to_string()),
                light_type: Some(LightType::Directional),
                color: Some(ColorValue::String("#fffbeb".to_string())),
                intensity: Some(1.5),
                position: Some([50.0, 100.0, 50.0]),
                target: Some([0.0, 0.0, 0.0]),
                cast_shadow: Some(true),
                ..Default::default()
            }),
            "spotlight" | "spot" => Some(LightConfig {
                name: Some("LaunchpadSpot".to_string()),
                description: Some("Focused directional spotlight cone".to_string()),
                light_type: Some(LightType::Spot),
                color: Some(ColorValue::String("#ffffff".to_string())),
                intensity: Some(2.5),
                position: Some([15.0, 30.0, 15.0]),
                target: Some([0.0, 5.0, 0.0]),
                angle: Some(45.0),
                penumbra: Some(0.3),
                distance: Some(100.0),
                decay: Some(2.0),
                cast_shadow: Some(true),
                ..Default::default()
            }),
            "point_lamp" | "point" => Some(LightConfig {
                name: Some("GantryPointLamp".to_string()),
                description: Some("Omnidirectional point light source".to_string()),
                light_type: Some(LightType::Point),
                color: Some(ColorValue::String("#fef3c7".to_string())),
                intensity: Some(2.0),
                position: Some([0.0, 12.0, 8.0]),
                distance: Some(40.0),
                decay: Some(2.0),
                cast_shadow: Some(true),
                ..Default::default()
            }),
            "studio_rig" => Some(LightConfig {
                name: Some("StudioRig".to_string()),
                description: Some("Balanced 3-point studio lighting setup".to_string()),
                lights: Some(vec![
                    LightConfig {
                        light_type: Some(LightType::Ambient),
                        color: Some(ColorValue::String("#ffffff".to_string())),
                        intensity: Some(0.4),
                        ..Default::default()
                    },
                    LightConfig {
                        light_type: Some(LightType::Directional),
                        color: Some(ColorValue::String("#ffffff".to_string())),
                        intensity: Some(1.2),
                        position: Some([30.0, 40.0, 30.0]),
                        target: Some([0.0, 0.0, 0.0]),
                        ..Default::default()
                    },
                    LightConfig {
                        light_type: Some(LightType::Directional),
                        color: Some(ColorValue::String("#818cf8".to_string())),
                        intensity: Some(0.6),
                        position: Some([-30.0, -20.0, -30.0]),
                        target: Some([0.0, 0.0, 0.0]),
                        ..Default::default()
                    },
                    LightConfig {
                        light_type: Some(LightType::Directional),
                        color: Some(ColorValue::String("#38bdf8".to_string())),
                        intensity: Some(0.4),
                        position: Some([0.0, -30.0, 20.0]),
                        target: Some([0.0, 0.0, 0.0]),
                        ..Default::default()
                    },
                ]),
                ..Default::default()
            }),
            "material_preview" | "material_light" => Some(LightConfig {
                name: Some("MaterialPreviewLight".to_string()),
                description: Some("Single uniform light source dispersing light evenly for material preview".to_string()),
                light_type: Some(LightType::Ambient),
                color: Some(ColorValue::String("#ffffff".to_string())),
                intensity: Some(1.2),
                ..Default::default()
            }),
            _ => None,
        }
    }
}
