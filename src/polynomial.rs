use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PolyTerm {
    pub power: usize,
    pub coeff: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(untagged)]
pub enum PolynomialConfig {
    Scalar(f64),
    Dense(Vec<f64>),
    Terms(Vec<PolyTerm>),
}

impl PolynomialConfig {
    pub fn to_coeffs(&self) -> Vec<f64> {
        match self {
            PolynomialConfig::Scalar(val) => vec![*val],
            PolynomialConfig::Dense(v) => v.clone(),
            PolynomialConfig::Terms(terms) => {
                let max_power = terms.iter().map(|t| t.power).max().unwrap_or(0);
                let mut coeffs = vec![0.0; max_power + 1];
                for t in terms {
                    coeffs[t.power] += t.coeff;
                }
                coeffs
            }
        }
    }
}

/// Polynomial representation P(s) = a_0 + a_1*s + a_2*s^2 + ... + a_n*s^n
#[derive(Debug, Clone, PartialEq)]
pub struct Polynomial {
    pub coeffs: Vec<f64>,
}

impl Polynomial {
    pub fn new(coeffs: Vec<f64>) -> Self {
        if coeffs.is_empty() {
            Self { coeffs: vec![0.0] }
        } else {
            Self { coeffs }
        }
    }

    pub fn from_config(config: &PolynomialConfig) -> Self {
        Self::new(config.to_coeffs())
    }

    /// Returns true if any term of power >= 1 is non-zero.
    pub fn has_higher_order_terms(&self) -> bool {
        self.coeffs.iter().skip(1).any(|&c| c.abs() > 1e-12)
    }

    /// Evaluate polynomial at s
    pub fn eval(&self, s: f64) -> f64 {
        let mut sum = 0.0;
        let mut s_power = 1.0;
        for &a in &self.coeffs {
            sum += a * s_power;
            s_power *= s;
        }
        sum
    }

    /// Computes the indefinite integral polynomial with constant C = 0
    pub fn integrate_indefinite(&self) -> Self {
        let mut new_coeffs = Vec::with_capacity(self.coeffs.len() + 1);
        new_coeffs.push(0.0);
        for (i, &a) in self.coeffs.iter().enumerate() {
            new_coeffs.push(a / ((i + 1) as f64));
        }
        Self::new(new_coeffs)
    }

    /// Evaluates definite integral from s_start to s_end
    pub fn integrate_definite(&self, s_start: f64, s_end: f64) -> f64 {
        let indefinite = self.integrate_indefinite();
        indefinite.eval(s_end) - indefinite.eval(s_start)
    }
}
