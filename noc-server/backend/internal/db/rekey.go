package db

import (
	"database/sql"
	"fmt"

	"noc-server/internal/vault"
)

// RekeySummary informa quantos registros foram recriptografados em cada tabela.
type RekeySummary struct {
	SSHKeys       int
	Credentials   int
	SNMPProfiles  int
	Notifications int
}

// RekeyNocDB descriptografa todos os segredos de noc.db com oldCipher e recriptografa
// atomicamente dentro de uma transação usando newCipher.
func RekeyNocDB(nocDB *sql.DB, oldCipher, newCipher *vault.Cipher) (*RekeySummary, error) {
	tx, err := nocDB.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	rekeyBlob := func(b []byte) ([]byte, bool, error) {
		if len(b) == 0 {
			return b, false, nil
		}
		plain, err := oldCipher.Decrypt(b)
		if err != nil {
			return nil, false, err
		}
		enc, err := newCipher.Encrypt(plain)
		if err != nil {
			return nil, false, err
		}
		return enc, true, nil
	}

	sum := &RekeySummary{}

	// 1. ssh_keys (key_enc)
	type idBlob struct {
		id   int64
		blob []byte
	}
	var sshItems []idBlob
	if rows, err := tx.Query(`SELECT id, key_enc FROM ssh_keys`); err == nil {
		for rows.Next() {
			var it idBlob
			if rows.Scan(&it.id, &it.blob) == nil {
				sshItems = append(sshItems, it)
			}
		}
		rows.Close()
	} else {
		return nil, fmt.Errorf("erro ao ler ssh_keys: %w", err)
	}
	for _, it := range sshItems {
		enc, changed, err := rekeyBlob(it.blob)
		if err != nil {
			return nil, fmt.Errorf("falha ao descriptografar ssh_keys#%d (verifique a chave antiga): %w", it.id, err)
		}
		if changed {
			if _, err := tx.Exec(`UPDATE ssh_keys SET key_enc = ? WHERE id = ?`, enc, it.id); err != nil {
				return nil, err
			}
			sum.SSHKeys++
		}
	}

	// 2. device_credentials (password_enc, ssh_key_enc, ssh_pass_enc, enable_pass_enc)
	type credRow struct {
		id                           int64
		pass, sshKey, sshPass, enPass []byte
	}
	var creds []credRow
	if rows, err := tx.Query(`SELECT id, password_enc, ssh_key_enc, ssh_pass_enc, enable_pass_enc FROM device_credentials`); err == nil {
		for rows.Next() {
			var c credRow
			if rows.Scan(&c.id, &c.pass, &c.sshKey, &c.sshPass, &c.enPass) == nil {
				creds = append(creds, c)
			}
		}
		rows.Close()
	} else {
		return nil, fmt.Errorf("erro ao ler device_credentials: %w", err)
	}
	for _, c := range creds {
		p2, ch1, err := rekeyBlob(c.pass)
		if err != nil {
			return nil, fmt.Errorf("falha ao descriptografar device_credentials#%d (password): %w", c.id, err)
		}
		k2, ch2, err := rekeyBlob(c.sshKey)
		if err != nil {
			return nil, fmt.Errorf("falha ao descriptografar device_credentials#%d (ssh_key): %w", c.id, err)
		}
		sp2, ch3, err := rekeyBlob(c.sshPass)
		if err != nil {
			return nil, fmt.Errorf("falha ao descriptografar device_credentials#%d (ssh_pass): %w", c.id, err)
		}
		ep2, ch4, err := rekeyBlob(c.enPass)
		if err != nil {
			return nil, fmt.Errorf("falha ao descriptografar device_credentials#%d (enable_pass): %w", c.id, err)
		}
		if ch1 || ch2 || ch3 || ch4 {
			if _, err := tx.Exec(
				`UPDATE device_credentials SET password_enc = ?, ssh_key_enc = ?, ssh_pass_enc = ?, enable_pass_enc = ? WHERE id = ?`,
				p2, k2, sp2, ep2, c.id,
			); err != nil {
				return nil, err
			}
			sum.Credentials++
		}
	}

	// 3. snmp_profiles (community_enc)
	var snmpItems []idBlob
	if rows, err := tx.Query(`SELECT id, community_enc FROM snmp_profiles`); err == nil {
		for rows.Next() {
			var it idBlob
			if rows.Scan(&it.id, &it.blob) == nil {
				snmpItems = append(snmpItems, it)
			}
		}
		rows.Close()
	} else {
		return nil, fmt.Errorf("erro ao ler snmp_profiles: %w", err)
	}
	for _, it := range snmpItems {
		enc, changed, err := rekeyBlob(it.blob)
		if err != nil {
			return nil, fmt.Errorf("falha ao descriptografar snmp_profiles#%d (verifique a chave antiga): %w", it.id, err)
		}
		if changed {
			if _, err := tx.Exec(`UPDATE snmp_profiles SET community_enc = ? WHERE id = ?`, enc, it.id); err != nil {
				return nil, err
			}
			sum.SNMPProfiles++
		}
	}

	// 4. notification_channels (url_enc)
	var notifItems []idBlob
	if rows, err := tx.Query(`SELECT id, url_enc FROM notification_channels`); err == nil {
		for rows.Next() {
			var it idBlob
			if rows.Scan(&it.id, &it.blob) == nil {
				notifItems = append(notifItems, it)
			}
		}
		rows.Close()
	} else {
		return nil, fmt.Errorf("erro ao ler notification_channels: %w", err)
	}
	for _, it := range notifItems {
		enc, changed, err := rekeyBlob(it.blob)
		if err != nil {
			return nil, fmt.Errorf("falha ao descriptografar notification_channels#%d (verifique a chave antiga): %w", it.id, err)
		}
		if changed {
			if _, err := tx.Exec(`UPDATE notification_channels SET url_enc = ? WHERE id = ?`, enc, it.id); err != nil {
				return nil, err
			}
			sum.Notifications++
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return sum, nil
}
