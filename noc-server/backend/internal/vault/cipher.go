package vault

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"io"
)

// Cipher encapsula criptografia autenticada AES-256-GCM para o cofre técnico
// (senhas SSH, chaves privadas, communities SNMP e tokens de webhook).
type Cipher struct {
	gcm cipher.AEAD
}

// NewCipher deriva uma chave de 32 bytes a partir do segredo mestre configurado.
func NewCipher(masterSecret string) (*Cipher, error) {
	if masterSecret == "" {
		return nil, errors.New("NOC_MASTER_KEY não pode estar vazia")
	}
	sum := sha256.Sum256([]byte(masterSecret))
	block, err := aes.NewCipher(sum[:])
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	return &Cipher{gcm: gcm}, nil
}

// Encrypt criptografa um texto plano gerando nonce aleatório por operação.
func (c *Cipher) Encrypt(plaintext []byte) ([]byte, error) {
	if len(plaintext) == 0 {
		return nil, nil
	}
	nonce := make([]byte, c.gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return nil, err
	}
	return c.gcm.Seal(nonce, nonce, plaintext, nil), nil
}

// Decrypt descriptografa um blob previamente gerado por Encrypt.
func (c *Cipher) Decrypt(ciphertext []byte) ([]byte, error) {
	if len(ciphertext) == 0 {
		return nil, nil
	}
	ns := c.gcm.NonceSize()
	if len(ciphertext) < ns {
		return nil, errors.New("dado criptografado inválido ou truncado")
	}
	nonce, payload := ciphertext[:ns], ciphertext[ns:]
	return c.gcm.Open(nil, nonce, payload, nil)
}
