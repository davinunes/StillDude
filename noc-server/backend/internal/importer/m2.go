package importer

import (
	"encoding/binary"
	"fmt"
	"net"
)

// M2Object representa um objeto decodificado do formato binário Nova M2 do The Dude.
type M2Object struct {
	TypeID uint32
	Fields map[uint32]any
}

// ParseM2 decodifica um BLOB da tabela `objs` do dude.db.
func ParseM2(blob []byte) (*M2Object, error) {
	if len(blob) < 12 || string(blob[:4]) != "M2\x01\x00" {
		return nil, fmt.Errorf("cabeçalho M2 inválido")
	}

	obj := &M2Object{
		TypeID: binary.LittleEndian.Uint32(blob[8:12]),
		Fields: make(map[uint32]any),
	}

	pos := 12
	for pos+4 <= len(blob) {
		tag := uint32(blob[pos]) | uint32(blob[pos+1])<<8 | uint32(blob[pos+2])<<16
		ftype := blob[pos+3]
		pos += 4

		switch {
		case ftype == 0x00:
			obj.Fields[tag] = false
		case ftype == 0x01:
			obj.Fields[tag] = true
		case ftype == 0x08:
			if pos+4 > len(blob) {
				return nil, fmt.Errorf("u32 truncado na tag 0x%x", tag)
			}
			obj.Fields[tag] = binary.LittleEndian.Uint32(blob[pos : pos+4])
			pos += 4
		case ftype == 0x09:
			if pos+1 > len(blob) {
				return nil, fmt.Errorf("u8 truncado na tag 0x%x", tag)
			}
			obj.Fields[tag] = uint32(blob[pos])
			pos++
		case ftype == 0x10:
			if pos+8 > len(blob) {
				return nil, fmt.Errorf("u64 truncado na tag 0x%x", tag)
			}
			obj.Fields[tag] = binary.LittleEndian.Uint64(blob[pos : pos+8])
			pos += 8
		case ftype == 0x11:
			if pos+1 > len(blob) {
				return nil, fmt.Errorf("u64_small truncado na tag 0x%x", tag)
			}
			obj.Fields[tag] = uint64(blob[pos])
			pos++
		case ftype == 0x18:
			if pos+16 > len(blob) {
				return nil, fmt.Errorf("addr6 truncado na tag 0x%x", tag)
			}
			b := make([]byte, 16)
			copy(b, blob[pos:pos+16])
			obj.Fields[tag] = b
			pos += 16
		case ftype == 0x20:
			if pos+2 > len(blob) {
				return nil, fmt.Errorf("str16 len truncado na tag 0x%x", tag)
			}
			ln := int(binary.LittleEndian.Uint16(blob[pos : pos+2]))
			pos += 2
			if pos+ln > len(blob) {
				return nil, fmt.Errorf("str16 body truncado na tag 0x%x", tag)
			}
			obj.Fields[tag] = string(blob[pos : pos+ln])
			pos += ln
		case ftype == 0x21:
			if pos+1 > len(blob) {
				return nil, fmt.Errorf("str8 len truncado na tag 0x%x", tag)
			}
			ln := int(blob[pos])
			pos++
			if pos+ln > len(blob) {
				return nil, fmt.Errorf("str8 body truncado na tag 0x%x", tag)
			}
			obj.Fields[tag] = string(blob[pos : pos+ln])
			pos += ln
		case ftype == 0x30:
			if pos+2 > len(blob) {
				return nil, fmt.Errorf("raw16 len truncado na tag 0x%x", tag)
			}
			ln := int(binary.LittleEndian.Uint16(blob[pos : pos+2]))
			pos += 2
			if pos+ln > len(blob) {
				return nil, fmt.Errorf("raw16 body truncado na tag 0x%x", tag)
			}
			b := make([]byte, ln)
			copy(b, blob[pos:pos+ln])
			obj.Fields[tag] = b
			pos += ln
		case ftype == 0x31:
			if pos+1 > len(blob) {
				return nil, fmt.Errorf("raw8 len truncado na tag 0x%x", tag)
			}
			ln := int(blob[pos])
			pos++
			if pos+ln > len(blob) {
				return nil, fmt.Errorf("raw8 body truncado na tag 0x%x", tag)
			}
			b := make([]byte, ln)
			copy(b, blob[pos:pos+ln])
			obj.Fields[tag] = b
			pos += ln
		case ftype&0x80 != 0:
			base := ftype & 0x7f
			if pos+2 > len(blob) {
				return nil, fmt.Errorf("array count truncado na tag 0x%x", tag)
			}
			cnt := int(binary.LittleEndian.Uint16(blob[pos : pos+2]))
			pos += 2
			switch base {
			case 0x08:
				arr := make([]uint32, 0, cnt)
				for i := 0; i < cnt; i++ {
					if pos+4 > len(blob) {
						return nil, fmt.Errorf("arr_u32 truncado")
					}
					arr = append(arr, binary.LittleEndian.Uint32(blob[pos:pos+4]))
					pos += 4
				}
				obj.Fields[tag] = arr
			case 0x18:
				arr := make([][]byte, 0, cnt)
				for i := 0; i < cnt; i++ {
					if pos+16 > len(blob) {
						return nil, fmt.Errorf("arr_addr6 truncado")
					}
					b := make([]byte, 16)
					copy(b, blob[pos:pos+16])
					arr = append(arr, b)
					pos += 16
				}
				obj.Fields[tag] = arr
			case 0x20:
				arr := make([]string, 0, cnt)
				for i := 0; i < cnt; i++ {
					if pos+2 > len(blob) {
						return nil, fmt.Errorf("arr_str len truncado")
					}
					ln := int(binary.LittleEndian.Uint16(blob[pos : pos+2]))
					pos += 2
					if pos+ln > len(blob) {
						return nil, fmt.Errorf("arr_str body truncado")
					}
					arr = append(arr, string(blob[pos:pos+ln]))
					pos += ln
				}
				obj.Fields[tag] = arr
			case 0x30:
				arr := make([][]byte, 0, cnt)
				for i := 0; i < cnt; i++ {
					if pos+2 > len(blob) {
						return nil, fmt.Errorf("arr_raw len truncado")
					}
					ln := int(binary.LittleEndian.Uint16(blob[pos : pos+2]))
					pos += 2
					if pos+ln > len(blob) {
						return nil, fmt.Errorf("arr_raw body truncado")
					}
					b := make([]byte, ln)
					copy(b, blob[pos:pos+ln])
					arr = append(arr, b)
					pos += ln
				}
				obj.Fields[tag] = arr
			default:
				return nil, fmt.Errorf("tipo de array desconhecido 0x%x", ftype)
			}
		default:
			return nil, fmt.Errorf("tipo de campo desconhecido 0x%x na tag 0x%x", ftype, tag)
		}
	}

	return obj, nil
}

func (o *M2Object) Str(tag uint32) string {
	if v, ok := o.Fields[tag].(string); ok {
		return v
	}
	return ""
}

func (o *M2Object) U32(tag uint32) (uint32, bool) {
	if v, ok := o.Fields[tag].(uint32); ok {
		return v, true
	}
	return 0, false
}

func (o *M2Object) I32(tag uint32) (int32, bool) {
	if v, ok := o.Fields[tag].(uint32); ok {
		return int32(v), true
	}
	return 0, false
}

func (o *M2Object) U64(tag uint32) (uint64, bool) {
	if v, ok := o.Fields[tag].(uint64); ok {
		return v, true
	}
	return 0, false
}

func (o *M2Object) U32Arr(tag uint32) []uint32 {
	if v, ok := o.Fields[tag].([]uint32); ok {
		return v
	}
	return nil
}

// Uint32ToIPv4 converte o endereço IPv4 little-endian do M2 para string.
func Uint32ToIPv4(ip uint32) string {
	b := make([]byte, 4)
	binary.LittleEndian.PutUint32(b, ip)
	return net.IP(b).String()
}
