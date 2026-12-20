use vml_core::polynomial::Polynomial;

#[test]
fn test_polynomial_evaluation() {
    // P(s) = 2 + 3s + 4s^2
    let poly = Polynomial::new(vec![2.0, 3.0, 4.0]);
    assert_eq!(poly.eval(0.0), 2.0);
    assert_eq!(poly.eval(1.0), 9.0);
    assert_eq!(poly.eval(2.0), 2.0 + 6.0 + 16.0); // 24.0
}

#[test]
fn test_polynomial_indefinite_integral() {
    // P(s) = 3 + 4s => Integral = 3s + 2s^2 + C (C=0)
    let poly = Polynomial::new(vec![3.0, 4.0]);
    let indefinite = poly.integrate_indefinite();
    assert_eq!(indefinite.coeffs, vec![0.0, 3.0, 2.0]);
}

#[test]
fn test_polynomial_definite_integral() {
    // P(s) = 2s => Definite Integral from 0 to 3 = [s^2]_0^3 = 9 - 0 = 9
    let poly = Polynomial::new(vec![0.0, 2.0]);
    let result = poly.integrate_definite(0.0, 3.0);
    assert!((result - 9.0).abs() < 1e-6);
}
